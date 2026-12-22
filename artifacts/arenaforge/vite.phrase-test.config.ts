import { mergeConfig } from "vite";
import baseConfig from "./vite.config";

export default mergeConfig(baseConfig, {
  server: {
    proxy: {
      "/api": {
        target: process.env.WAVEYARD_PHRASE_TEST_API ?? "http://127.0.0.1:8091",
        changeOrigin: false,
      },
    },
  },
});
