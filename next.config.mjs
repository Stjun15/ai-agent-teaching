/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // 关掉开发态左下角的 Next 圆形徽标：它固定悬浮在视口上，
  // 会盖住页面小字，录演示时也碍事。生产构建本就不显示。
  devIndicators: false,
  allowedDevOrigins: ["*.trycloudflare.com", "localhost:3000"],
  serverExternalPackages: [
    "@earendil-works/pi-ai",
    "@earendil-works/pi-coding-agent",
    "@earendil-works/chord",
    "@earendil-works/pi-agent-core",
  ],
  experimental: {
    optimizePackageImports: ["lucide-react", "motion", "zustand"],
  },
};

export default nextConfig;
