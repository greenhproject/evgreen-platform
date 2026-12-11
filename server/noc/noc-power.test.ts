import {describe,expect,it} from "vitest";
import {resolveNocSessionPower} from "./noc-energy";
const now=new Date("2026-12-11T03:40:00Z");
const at=(seconds:number)=>new Date(now.getTime()-seconds*1000);
describe("NOC potencia medida, no capacidad nominal",()=>{
 it("conserva un cero medido más reciente que una potencia positiva",()=>expect(resolveNocSessionPower({currentPower:0,lastMeterSampleAt:at(10)}, {currentPower:5.5,lastMeterUpdate:at(30)},now)).toBe(0));
 it("usa lectura persistida más nueva que memoria de otra instancia",()=>expect(resolveNocSessionPower({currentPower:5.5,lastMeterSampleAt:at(50)}, {currentPower:0,lastMeterUpdate:at(10)},now)).toBe(0));
 it("usa fallback sin memoria tras reinicio",()=>expect(resolveNocSessionPower(undefined,{currentPower:5.5,lastMeterUpdate:at(30)},now)).toBe(5.5));
 it("no inventa potencia sin datos",()=>expect(resolveNocSessionPower(undefined,undefined,now)).toBeNull());
 it("descarta datos antiguos, futuros o inválidos",()=>{
  expect(resolveNocSessionPower({currentPower:5.5,lastMeterSampleAt:at(181)},undefined,now)).toBeNull();
  expect(resolveNocSessionPower({currentPower:5.5,lastMeterSampleAt:at(-1)},undefined,now)).toBeNull();
  expect(resolveNocSessionPower({currentPower:Number.NaN,lastMeterSampleAt:at(1)},undefined,now)).toBeNull();
 });
});
