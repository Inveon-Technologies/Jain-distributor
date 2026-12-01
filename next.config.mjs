/** @type {import('next').NextConfig} */
const nextConfig = {
  // Self-contained server bundle for the Docker image.
  output: "standalone",
  optimizeFonts: false,
  // No image optimizer endpoint: the app only shows its own small logos, and /_next/image has had
  // several remote-code-execution and DoS advisories in Next 14 that are only fixed in Next 16.
  images: { unoptimized: true },
  poweredByHeader: false,
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
