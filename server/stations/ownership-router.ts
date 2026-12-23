import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { adminProcedure, router } from "../_core/trpc";
import { withStationOwnershipService } from "./ownership-service";

const ownershipAdmin = adminProcedure.use(({ ctx, next }) => {
  if (ctx.user.isActive === 0) throw new TRPCError({ code: "FORBIDDEN", message: "La cuenta de administrador no está activa." });
  return next({ ctx });
});
const stationId = z.number().int().positive();

export const stationOwnershipRouter = router({
  get: ownershipAdmin.input(z.object({ stationId }).strict())
    .query(({ input }) => withStationOwnershipService(service => service.get(input.stationId))),
  searchOwners: ownershipAdmin.input(z.object({
    stationId, query: z.string().trim().min(2, "Escribe al menos dos caracteres.").max(100),
  }).strict()).query(({ input }) => withStationOwnershipService(service => service.searchOwners(input.stationId, input.query))),
  reassign: ownershipAdmin.input(z.object({
    stationId, expectedOwnerId: z.number().int().positive(), newOwnerId: z.number().int().positive(),
    reason: z.string().trim().min(5, "Escribe un motivo de al menos cinco caracteres.").max(500),
    requestId: z.string().uuid(), confirmed: z.literal(true),
  }).strict()).mutation(({ input, ctx }) => withStationOwnershipService(service => service.reassign(input, ctx.user.id))),
});
