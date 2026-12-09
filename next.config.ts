import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["oracledb"], // load the Oracle driver from node_modules, don't bundle it
};

export default nextConfig;
