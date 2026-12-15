import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  devIndicators: false,
  poweredByHeader: false,
  output: process.env.DROPZONE_STANDALONE === "1" ? "standalone" : undefined,
  serverExternalPackages: ["minio", "nodemailer", "pdfkit", "fontkit"],
  turbopack: { root: __dirname },
};

export default config;
