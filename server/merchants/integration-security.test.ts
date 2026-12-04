import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
const mocked = vi.hoisted(() => ({ ipv4: ["93.184.216.34"], ipv6: [] as string[], request: vi.fn(), response: "", status: 200 }));
vi.mock("../_core/env", () => ({ ENV: { cookieSecret: "isolated-crypto-secret-32chars-or-more" } }));
vi.mock("node:dns/promises", () => ({ Resolver: class { async resolve4() { return mocked.ipv4; } async resolve6() { return mocked.ipv6; } } }));
vi.mock("node:https", () => ({ request: mocked.request }));
import { canonicalJSON, decryptWebhookSecret, encryptWebhookSecret, hmac, isPublicAddress, safeEqual, sendSignedWebhook, validateWebhookURL } from "./integration-security";
const secret = "test-webhook-secret", body = canonicalJSON({ id: "event-id", ackChallenge: "unique-challenge", type: "integration.challenge" });
beforeEach(() => {
  mocked.ipv4 = ["93.184.216.34"]; mocked.ipv6 = []; mocked.status = 200;
  mocked.response = JSON.stringify({ eventId: "event-id", challenge: "unique-challenge", signature: hmac(secret, "ack.event-id.unique-challenge") });
  mocked.request.mockReset();
  mocked.request.mockImplementation((_url: URL, _options: any, callback: (r: any) => void) => {
    const req = new EventEmitter() as any;
    req.destroy = (error: Error) => { req.emit("error", error); req.emit("close"); };
    req.end = () => queueMicrotask(() => {
      const res = new EventEmitter() as any; res.statusCode = mocked.status; callback(res);
      res.emit("data", Buffer.from(mocked.response)); res.emit("end"); req.emit("close");
    });
    return req;
  });
});
describe("SSRF y firma de webhook", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.2", "169.254.169.254", "100.64.1.1", "0.0.0.0", "224.0.0.1", "198.18.0.1", "192.0.2.1", "203.0.113.1", "::1", "::", "fc00::1", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::a00:1", "2002:a00:1::", "2001:db8::1", "2001:0000::1"])("bloquea %s", address => expect(isPublicAddress(address)).toBe(false));
  it.each(["8.8.8.8", "93.184.216.34", "2606:4700:4700::1111", "2001:4860:4860::8888"])("admite global %s", address => expect(isPublicAddress(address)).toBe(true));
  it.each(["http://owned.example/", "https://user:password@owned.example/", "https://owned.example:8443/", "https://127.0.0.1/", "https://[::ffff:7f00:1]/", "https://owned.example/#secret"])("rechaza URL insegura %s", url => expect(() => validateWebhookURL(url)).toThrow());
  it("bloquea conjunto DNS mixto público/privado antes de HTTPS", async () => {
    mocked.ipv4 = ["93.184.216.34", "10.0.0.1"];
    await expect(sendSignedWebhook("https://owned.example/webhook", body, secret, 1000)).rejects.toThrow("UNSAFE_WEBHOOK_DNS");
    expect(mocked.request).not.toHaveBeenCalled();
    mocked.ipv4 = ["93.184.216.34"]; mocked.ipv6 = ["::ffff:7f00:1"];
    await expect(sendSignedWebhook("https://owned.example/webhook", body, secret, 1000)).rejects.toThrow("UNSAFE_WEBHOOK_DNS");
  });
  it("fija DNS, conserva Host/TLS/SNI, firma bytes exactos, ACK remoto firmado", async () => {
    expect(await sendSignedWebhook("https://owned.example/webhook", body, secret, 1000)).toBe(true);
    const [url, options] = mocked.request.mock.calls[0]; expect(url.hostname).toBe("owned.example"); expect(options.servername).toBe("owned.example"); expect(options.agent).toBe(false); expect(options.rejectUnauthorized).not.toBe(false);
    const cb = vi.fn(); options.lookup("owned.example", {}, cb); expect(cb).toHaveBeenCalledWith(null, "93.184.216.34", 4);
    mocked.ipv4 = ["127.0.0.1"]; // A later DNS change cannot alter the pinned lookup.
    const cb2 = vi.fn(); options.lookup("owned.example", { all: true }, cb2); expect(cb2).toHaveBeenCalledWith(null, [{ address: "93.184.216.34", family: 4 }]);
    expect(options.headers["X-EVGreen-Signature"]).toBe(`v1=${hmac(secret, `1000.${body}`)}`);
  });
  it("HTTP 200 genérico, desafío incorrecto, firma incorrecta y redirects nunca verifican", async () => {
    mocked.response = '{"ok":true}'; expect(await sendSignedWebhook("https://owned.example/", body, secret, 1000)).toBe(false);
    mocked.response = JSON.stringify({ eventId: "event-id", challenge: "wrong", signature: hmac(secret, "ack.event-id.unique-challenge") }); expect(await sendSignedWebhook("https://owned.example/", body, secret, 1000)).toBe(false);
    mocked.response = JSON.stringify({ eventId: "event-id", challenge: "unique-challenge", signature: "0".repeat(64) }); expect(await sendSignedWebhook("https://owned.example/", body, secret, 1000)).toBe(false);
    mocked.status = 302; expect(await sendSignedWebhook("https://owned.example/", body, secret, 1000)).toBe(false); expect(mocked.request).toHaveBeenCalledTimes(4);
  });
  it("secreto cifrado estable HKDF, IV único y AAD por merchant", () => {
    const encrypted = encryptWebhookSecret(secret, 1), second = encryptWebhookSecret(secret, 1);
    expect(encrypted).not.toContain(secret); expect(encrypted).not.toBe(second); expect(decryptWebhookSecret(encrypted, 1)).toBe(secret);
    expect(() => decryptWebhookSecret(encrypted, 2)).toThrow();
    expect(safeEqual("abc", "ab")).toBe(false); expect(safeEqual("abc", "abc")).toBe(true);
  });
});
