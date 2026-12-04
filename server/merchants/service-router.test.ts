import { describe, expect, it } from "vitest";
import { merchantRewardsRouter } from "./router";
import type { TrpcContext } from "../_core/context";
describe("merchantRewards exact router contract", () => {
  it("exports every agreed endpoint and no extra privileged endpoint", () => {
    expect(Object.keys(merchantRewardsRouter._def.procedures).sort()).toEqual(["listMine", "createMerchant", "getDashboard", "saveProfile", "saveBranch", "saveBenefit", "addMember", "updateMember", "requestActivation", "adminList", "adminReview", "memberCard", "catalog", "myRedemptions", "requestRedemption", "approveRedemption", "confirmRedemption", "cancelRedemption", "reverseRedemption"].sort());
  });
  it("rejects unauthenticated customer, merchant and admin calls before any DB access", async () => {
    const caller = merchantRewardsRouter.createCaller({ user: null, req: {}, res: {} } as TrpcContext);
    await expect(caller.memberCard({})).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller.listMine()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller.myRedemptions()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller.adminList()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.confirmRedemption({ merchantId: 1, id: "00000000-0000-4000-8000-000000000001", idempotencyKey: "test-only-key" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
