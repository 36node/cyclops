import { nextConfig } from "@repo/next-config";
import type { NextConfig } from "next";

export default {
  ...nextConfig,
  // 折叠侧栏时，左下角的开发按钮会挡住账户菜单。
  devIndicators: { position: "bottom-right" },
} satisfies NextConfig;
