import { productionRewardStore, type RewardStore } from "./service-repository";
import { createRedemptionService } from "./service-redemptions";
import { createManagementService } from "./service-management";
export type { MerchantActor, MerchantScope } from "./access";
export type { RewardStore, RewardRepository } from "./service-repository";
export function createMerchantRewardsService(store: RewardStore, clock: () => number = Date.now) {
  return { ...createManagementService(store, clock), ...createRedemptionService(store, clock) };
}
export const merchantRewardsService = createMerchantRewardsService(productionRewardStore);
export const { listMine, createMerchant, getDashboard, saveProfile, saveBranch, saveBenefit, addMember, updateMember, requestActivation, adminList, adminReview, memberCard, catalog, myRedemptions, requestRedemption, approveRedemption, confirmRedemption, cancelRedemption, reverseRedemption, listMerchantBenefits, getMerchantRedemption, processMerchantRewardsExpiry } = merchantRewardsService;
