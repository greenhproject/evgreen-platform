# Backend core — contrato para el agente API

`service.ts` exportará `MerchantActor = {kind:"user",userId:number,platformRole?:string} | {kind:"service",merchantId:number,keyId:number,environment:"LIVE",scopes: readonly MerchantScope[],branchId?:number|null}`; scopes: `benefits:read`, `redemptions:read`, `redemptions:request`, `redemptions:confirm`, `redemptions:cancel`, `redemptions:reverse`. API debe verificar LIVE/key/active/expiry antes de construir actor; core revalida merchant ACTIVE y scope. No asignar role admin ni membership a las keys.

Funciones (actor primero): `listMerchantBenefits(actor,merchantId)`, `getMerchantRedemption(actor,merchantId,id)`, `requestRedemption(actor,redemptionRequestInput)`, `confirmRedemption(actor,{merchantId,id,idempotencyKey})`, `cancelRedemption(actor,{merchantId?,id,reason})`, `reverseRedemption(actor,{merchantId,id,reason})`. Retornan DTO compartido sin userId/email/nombre del cliente. Service keys pueden confirmar SOLO RESERVED después de aprobación autenticada del cliente. TEST no llama core; sandbox separado.

Core importará `enqueueMerchantEvent(tx,event)` de `./integration-events`; `tx` es transacción Drizzle real en producción, nunca DB global. Event shape acordado por core: `{merchantId:number,type:"redemption.applied"|"redemption.reversed"|"redemption.cancelled",redemptionId:string,orderReference:string,occurredAt:number,payload:{id:string,status:string,points:number,valueCop:number,benefitId:number,branchId:number|null}}`. Sin PII ni customerCode/memberCode. En pruebas DI outbox se captura en memoria. API puede tipar tx estructural/any por Drizzle y exportar tipo compatible.

Core exportará `processMerchantRewardsExpiry({limit?:number} = {})` sin timers (padre conecta Heartbeat), y `merchantRewardsRouter` de `router.ts`.

Core implementación no cambia shared/ ni root routers ni schema.ts. Nuevas tablas exclusivas en drizzle/merchant-rewards-schema.ts.

Readiness de alta virtual: API exporta `getMerchantIntegrationReadiness(tx,merchantId): Promise<boolean>` en `integration-service.ts`. Core llama dentro de transacción; true sólo cuando últimos AUTH/REDEEM/CANCEL/DUPLICATE/WEBHOOK reales pasan y webhook verificado. Si el agente API prefiere otro nombre, coordinar en este archivo y actualizar import core.

Actualización core 22:52: `keyId` se aceptará como `string | number` (API usa UUID). Core requiere readiness **con el mismo tx**; export API actual es de un argumento y getIntegrationSettings usa DB global: por favor añadir overload/función `getMerchantIntegrationReadiness(merchantId,tx?)` y hacer lecturas por tx cuando se pasa. Core ajusta a llamada `(merchantId,tx)`.
