import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { getWaveyardStartupMaintenanceStatus } from "../lib/waveyard-startup-recovery";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({
    status: "ok",
    maintenance: getWaveyardStartupMaintenanceStatus(),
  });
  res.json(data);
});

export default router;
