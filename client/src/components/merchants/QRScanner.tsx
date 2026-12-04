import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { actionClass, brandClass, ErrorNotice, Loading } from "./Shared";
import { errorMessage } from "./helpers";
export default function MerchantQRScanner({
  onCode,
  onClose,
}: {
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  const id = `merchant-qr-${useId().replace(/:/g, "")}`;
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let disposed = false;
    let scanner: import("html5-qrcode").Html5Qrcode | undefined;
    let shutdown: Promise<void> | undefined;
    const stop = () => {
      if (shutdown) return shutdown;
      shutdown = (async () => {
        if (!scanner) return;
        if (scanner.isScanning) {
          try {
            await scanner.stop();
          } catch {
            /* The stream may already be closed. */
          }
        }
        try {
          scanner.clear();
        } catch {
          /* Reader container can have unmounted. */
        }
      })();
      return shutdown;
    };
    void (async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (disposed) return;
        scanner = new Html5Qrcode(id);
        await scanner.start(
          { facingMode: "environment" },
          { fps: 8, qrbox: { width: 230, height: 230 }, aspectRatio: 1 },
          decoded => {
            if (disposed) return;
            disposed = true;
            void stop().then(() => {
              onCode(decoded.trim());
              onClose();
            });
          },
          () => {}
        );
        if (disposed) {
          shutdown = undefined;
          await stop();
        } else setReady(true);
      } catch (e) {
        if (!disposed)
          setError(
            `No se pudo abrir la cámara. Revisa el permiso y usa el código manual si lo prefieres. ${errorMessage(e)}`
          );
      }
    })();
    return () => {
      disposed = true;
      void stop();
    };
  }, [id, onCode, onClose]);
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className={`${brandClass} max-h-[90dvh] max-w-md overflow-y-auto`}
      >
        <DialogHeader>
          <DialogTitle>Escanear código del cliente</DialogTitle>
          <DialogDescription>
            Solo lee el código temporal de Rewards. Escanear no descuenta
            puntos.
          </DialogDescription>
        </DialogHeader>
        {!ready && !error && <Loading text="Solicitando permiso de cámara…" />}
        <div id={id} className="min-h-52 overflow-hidden rounded-xl" />
        <ErrorNotice error={error} />
        <Button variant="outline" className={actionClass} onClick={onClose}>
          Cerrar y usar código manual
        </Button>
      </DialogContent>
    </Dialog>
  );
}
