import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Exclude from the server (SSR) webpack bundle — require() at runtime instead.
  // This stops webpack from trying to parse onnxruntime-node native .node binaries.
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "onnxruntime-web"],

  webpack(config, { isServer }) {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        crypto: false,
      };
    }
    return config;
  },
};

export default nextConfig;
