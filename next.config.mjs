/** @type {import('next').NextConfig} */
const nextConfig = {
  // Self-contained server bundle for the Docker image.
  output: "standalone",
  optimizeFonts: false,
  // No image optimizer endpoint: the app only shows its own small logos, and /_next/image has had
  // several remote-code-execution and DoS advisories in Next 14 that are only fixed in Next 16.
  images: { unoptimized: true },
  poweredByHeader: false,
  // Logos in public/ were served with max-age=0, so every page view asked for them again.
  // A day of caching (then revalidated in the background) is safe for files that keep their name.
  async headers() {
    return [
      {
        source: "/images/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
    ];
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
