import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { config } from "../../config.js";
import { pool, withTransaction } from "../../db/pool.js";
import { badRequest, forbidden, HttpError, notFound } from "../../lib/errors.js";
import { idParams, isoDate, pageMeta, pagination, uuid } from "../../lib/schemas.js";
import { businessDayRange } from "../../lib/time.js";
import { parse } from "../../lib/validate.js";
import { authenticate, currentUser, requireAdmin, requireRole, type AuthUser } from "../../middleware/auth.js";
import { invalidateItemCatalog, itemMatcher, keepMasterItems } from "../items/catalog.js";
import { marathiSynonyms } from "../items/synonyms.js";
import { isDevanagari } from "../voice/phonetic.js";
import { isPriceToken, parseOrderText, sizeOf } from "../voice/parser.js";

export const ordersRouter = Router();
ordersRouter.use(authenticate);

/** Salespersons can change their own order for this long after confirming it; then it is locked. */
export const SALES_EDIT_WINDOW_MINUTES = 30;

const orderStatus = z.enum(["CONFIRMED", "DELIVERED", "CANCELLED"]);

const item = z.object({
  name: z.string().trim().min(1).max(200),
  nameEn: z.string().trim().max(200).optional(),
  quantity: z.number().positive().max(1_000_000),
  unit: z.string().trim().min(1).max(50),
  unitCode: z.string().trim().max(20).optional(),
  /** Item Master entry this line is for. */
  itemId: uuid.optional().nullable(),
  itemName: z.string().trim().max(200).optional().nullable(),
  itemUnit: z.string().trim().max(50).optional().nullable(),
  /**
   * The salesperson chose this item by hand on the review screen: the spoken name is saved as an
   * alias of the item so it is suggested first next time. Not stored on the order.
   */
  itemPicked: z.boolean().optional(),
});

const createBody = z.object({
  shopId: uuid,
  transcribedText: z.string().trim().min(1).max(5000),
  /** Reviewed items from the client; parsed from the transcript when omitted. */
  items: z.array(item).max(200).optional(),
  notes: z.string().trim().max(1000).optional(),
});

const updateBody = z
  .object({
    transcribedText: z.string().trim().min(1).max(5000),
    items: z.array(item).max(200),
    notes: z.string().trim().max(1000).nullable(),
    status: orderStatus,
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, "Provide at least one field to update");

const listQuery = pagination.extend({
  pageSize: z.coerce.number().int().min(1).max(500).default(25),
  date: isoDate.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  salespersonId: uuid.optional(),
  villageId: uuid.optional(),
  shopId: uuid.optional(),
  status: orderStatus.optional(),
  q: z.string().trim().max(100).optional(),
});

const ORDER_SELECT = `
  SELECT o.id, o.order_number AS "orderNumber", 'ORD-' || o.order_number AS "displayId",
         o.transcribed_text AS "transcribedText", o.items, o.status, o.notes,
         o.created_at AS "createdAt", o.updated_at AS "updatedAt",
         o.created_at + make_interval(mins => ${SALES_EDIT_WINDOW_MINUTES}) AS "editableUntil",
         (SELECT count(*)::int FROM order_prints p WHERE p.order_id = o.id) AS "printCount",
         o.salesperson_id AS "salespersonId", o.village_id AS "villageId", o.shop_id AS "shopId",
         json_build_object('id', u.id, 'name', u.name, 'nameEn', u.name_en, 'mobile', u.mobile) AS salesperson,
         json_build_object('id', v.id, 'marathiName', v.marathi_name, 'englishName', v.english_name) AS village,
         json_build_object('id', s.id, 'name', s.name, 'nameEn', s.name_en, 'ownerName', s.owner_name,
                           'ownerNameEn', s.owner_name_en, 'mobile', s.mobile, 'address', s.address) AS shop
    FROM orders o
    JOIN users u    ON u.id = o.salesperson_id
    JOIN villages v ON v.id = o.village_id
    JOIN shops s    ON s.id = o.shop_id`;

async function getOrder(id: string, user: AuthUser) {
  const { rows } = await pool.query(`${ORDER_SELECT} WHERE o.id = $1`, [id]);
  const order = rows[0];
  if (!order) throw notFound("Order");
  if (user.role === "SALESPERSON" && order.salespersonId !== user.id) throw forbidden();
  return order;
}

/** POST /orders – salesperson saves a reviewed voice order ("ऑर्डर सेव्ह करा"). Also logs a shop visit. */
ordersRouter.post("/", requireRole("SALESPERSON"), async (req, res) => {
  const user = currentUser(req);
  const body = parse(createBody, req.body);
  const shop = await pool.query<{ villageId: string }>(
    `SELECT s.village_id AS "villageId" FROM shops s JOIN villages v ON v.id = s.village_id
      WHERE s.id = $1 AND s.deleted_at IS NULL AND v.deleted_at IS NULL`,
    [body.shopId],
  );
  if (!shop.rows[0]) throw badRequest("Shop does not exist");
  const villageId = shop.rows[0].villageId;

  let items: z.infer<typeof item>[];
  if (body.items) items = body.items;
  else {
    const matcher = await itemMatcher();
    items = keepMasterItems(parseOrderText(body.transcribedText, { isKnownWord: matcher.isKnownWord }), matcher)
      .items.map(({ suggestions: _suggestions, ...rest }) => rest);
  }
  const learned = items.filter((i) => i.itemPicked && i.itemId).map((i) => ({ itemId: i.itemId!, alias: aliasOf(i.name) }));
  items = items.map(({ itemPicked: _picked, ...rest }) => rest);
  if (!items.length) {
    throw badRequest("No items could be read from the order. Please edit the text or re-record.");
  }

  const orderId = await withTransaction(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO orders (salesperson_id, village_id, shop_id, transcribed_text, items, notes)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [user.id, villageId, body.shopId, body.transcribedText, JSON.stringify(items), body.notes ?? null],
    );
    await client.query(
      `INSERT INTO visits (salesperson_id, village_id, shop_id, order_id) VALUES ($1, $2, $3, $4)`,
      [user.id, villageId, body.shopId, rows[0].id],
    );
    for (const { itemId, alias } of learned) {
      if (!alias) continue;
      await client.query(
        `UPDATE items SET aliases = array_append(aliases, $2), updated_at = now()
          WHERE id = $1 AND deleted_at IS NULL AND NOT ($2 = ANY(aliases)) AND cardinality(aliases) < 30
            AND lower(coalesce(marathi_name, '')) <> lower($2)`,
        [itemId, alias],
      );
    }
    return rows[0].id;
  });
  if (learned.length) invalidateItemCatalog();

  res.status(201).json({ data: await getOrder(orderId, user) });
});

/** "पार्ले जी ₹10" → "पार्ले जी": the spoken product words, without price or pack size, as an item alias. */
function aliasOf(name: string): string | undefined {
  const words = name.split(/\s+/).filter((w) => w && !isPriceToken(w) && !sizeOf(w));
  // Generic words alone ("साबण", "मोठा साबण") would send every soap to this one item.
  if (words.every((w) => marathiSynonyms(w))) return undefined;
  const alias = words.join(" ").slice(0, 100);
  return alias.length > 1 && isDevanagari(alias) ? alias : undefined;
}

/** GET /orders – admins see everything; salespersons only their own orders. */
ordersRouter.get("/", async (req, res) => {
  const user = currentUser(req);
  const f = parse(listQuery, req.query);
  if (f.from && f.to && f.from > f.to) throw badRequest("'from' must be on or before 'to'");

  const conditions: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    conditions.push(sql.replace("?", `$${params.length}`));
  };

  if (user.role === "SALESPERSON") add("o.salesperson_id = ?", user.id);
  else if (f.salespersonId) add("o.salesperson_id = ?", f.salespersonId);
  if (f.date) {
    const { start, end } = businessDayRange(f.date);
    add("o.created_at >= ?", start);
    add("o.created_at < ?", end);
  }
  if (f.from) add("o.created_at >= ?", businessDayRange(f.from).start);
  if (f.to) add("o.created_at < ?", businessDayRange(f.to).end);
  if (f.villageId) add("o.village_id = ?", f.villageId);
  if (f.shopId) add("o.shop_id = ?", f.shopId);
  if (f.status) add("o.status = ?", f.status);
  if (f.q) {
    params.push(f.q);
    const p = `$${params.length}`;
    conditions.push(`(o.transcribed_text ILIKE '%' || ${p} || '%' OR s.name ILIKE '%' || ${p} || '%'
      OR s.name_en ILIKE '%' || ${p} || '%' OR u.name ILIKE '%' || ${p} || '%' OR u.name_en ILIKE '%' || ${p} || '%'
      OR ('ORD-' || o.order_number) ILIKE '%' || ${p} || '%')`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const [{ rows }, count] = await Promise.all([
    pool.query(`${ORDER_SELECT} ${where} ORDER BY o.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [
      ...params,
      f.pageSize,
      (f.page - 1) * f.pageSize,
    ]),
    pool.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM orders o JOIN users u ON u.id = o.salesperson_id
         JOIN shops s ON s.id = o.shop_id ${where}`,
      params,
    ),
  ]);
  res.json({ data: rows, meta: pageMeta(f.page, f.pageSize, count.rows[0].total) });
});

ordersRouter.get("/:id", async (req, res) => {
  const { id } = parse(idParams, req.params);
  res.json({ data: await getOrder(id, currentUser(req)) });
});

/**
 * PATCH /orders/:id – admin corrects a transcription / items or moves the order through its lifecycle.
 * A salesperson may change the items, text and notes of their own confirmed order within
 * SALES_EDIT_WINDOW_MINUTES of confirming it (counted from the first confirmation, not restarted by edits).
 */
ordersRouter.patch("/:id", async (req, res) => {
  const user = currentUser(req);
  const { id } = parse(idParams, req.params);
  const b = parse(updateBody, req.body);
  const order = await getOrder(id, user);
  if (user.role === "SALESPERSON") {
    if (b.status !== undefined) throw forbidden();
    if (order.status !== "CONFIRMED" || Date.now() > new Date(order.editableUntil).getTime()) {
      throw new HttpError(
        403,
        "ORDER_LOCKED",
        `Orders can only be edited within ${SALES_EDIT_WINDOW_MINUTES} minutes of confirming them.`,
      );
    }
    if (b.items && !b.items.length) throw badRequest("An order needs at least one item.");
  }
  await pool.query(
    `UPDATE orders SET
       transcribed_text = COALESCE($2, transcribed_text),
       items  = COALESCE($3::jsonb, items),
       notes  = CASE WHEN $4::boolean THEN $5 ELSE notes END,
       status = COALESCE($6, status),
       updated_at = now()
     WHERE id = $1`,
    [id, b.transcribedText ?? null, b.items ? JSON.stringify(b.items.map(({ itemPicked: _p, ...rest }) => rest)) : null, b.notes !== undefined,
      b.notes ?? null, b.status ?? null],
  );
  res.json({ data: await getOrder(id, user) });
});

const printBody = z.object({ language: z.enum(["mr", "en"]).optional() });

/** Each call adds a row, so cap it well above any real printing pace. */
const printLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: config.NODE_ENV === "test" ? 1000 : 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: { code: "TOO_MANY_REQUESTS", message: "Too many prints, please try again in a minute" } },
});

/** POST /orders/:id/prints – admin printed the order receipt; the count drives the ticks in the order list. */
ordersRouter.post("/:id/prints", printLimiter, requireAdmin, async (req, res) => {
  const user = currentUser(req);
  const { id } = parse(idParams, req.params);
  const b = parse(printBody, req.body ?? {});
  await getOrder(id, user);
  await pool.query("INSERT INTO order_prints (order_id, printed_by, language) VALUES ($1, $2, $3)", [
    id,
    user.id,
    b.language ?? null,
  ]);
  res.status(201).json({ data: await getOrder(id, user) });
});

/**
 * DELETE /orders/:id – admin removes an order. It is moved to deleted_orders (kept for lookup or manual
 * restore) so it no longer appears in any list, dashboard, report or export.
 */
ordersRouter.delete("/:id", requireAdmin, async (req, res) => {
  const user = currentUser(req);
  const { id } = parse(idParams, req.params);
  await getOrder(id, user);
  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO deleted_orders SELECT o.*, now(), $2 FROM orders o WHERE o.id = $1`,
      [id, user.id],
    );
    await client.query("DELETE FROM orders WHERE id = $1", [id]);
  });
  res.status(204).end();
});
