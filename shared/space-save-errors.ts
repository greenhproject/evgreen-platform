export function humanizeSpaceError(message: string, action: "crear" | "actualizar"): string {
  const fallback = `No fue posible ${action} el espacio por un fallo de guardado. Conserva los datos e inténtalo de nuevo; si persiste, contacta a soporte.`;
  if (/unknown column|doesn't exist|no such column|no such table/i.test(message)) {
    return `No fue posible ${action} el espacio por un problema de configuración del almacenamiento. Contacta a soporte; cambiar puntos por comas no lo resuelve.`;
  }
  if (/out of range|data truncated|value is out of range/i.test(message)) {
    if (/out of range value for column ['`"]estimated_?roi_?percent['`"]/i.test(message)) {
      return "El ROI excede el rango del resumen financiero. Revisa el valor de inversión en pesos COP; no cambies los datos solares para corregir este fallo.";
    }
    return `Un valor excede el rango que puede almacenar el sistema. No fue posible ${action} el espacio; solicita a soporte identificar el campo antes de cambiar las cifras.`;
  }
  if (/failed query|insert into|update [`"]?\w+|select .* from|incorrect decimal|sqlstate|params:|database|base de datos|internal server error/i.test(message)) {
    return fallback;
  }
  return message.trim() || fallback;
}

/** Clasifica causas anidadas sin devolver consultas, parámetros o datos personales. */
export function safeSpacePersistenceError(error: unknown, action: "crear" | "actualizar" = "actualizar"): string {
  const messages: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === "object" && !seen.has(current); depth++) {
    seen.add(current);
    const node = current as { message?: unknown; cause?: unknown };
    if (typeof node.message === "string") messages.push(node.message);
    current = node.cause;
  }
  const technical = messages.join("\n");
  if (/unknown column|doesn't exist|no such column|no such table|out of range|data truncated|value is out of range|failed query|insert into|update [`"]?\w+|select .* from|incorrect decimal|sqlstate|params:|database|base de datos|internal server error/i.test(technical)) {
    return humanizeSpaceError(technical, action);
  }
  return `No fue posible ${action} el espacio por un fallo de guardado. Conserva los datos e inténtalo de nuevo; si persiste, contacta a soporte.`;
}

/** Diagnóstico mínimo para soporte; jamás retorna message, sql, params o valores. */
export function spacePersistenceDiagnostic(error: unknown): { databaseCode?: string; errno?: number } {
  const diagnostic: { databaseCode?: string; errno?: number } = {};
  const seen = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current && typeof current === "object" && !seen.has(current); depth++) {
    seen.add(current);
    const node = current as { code?: unknown; errno?: unknown; cause?: unknown };
    if (typeof node.code === "string" && /^(?:ER_|PROTOCOL_)[A-Z0-9_]{1,60}$/.test(node.code)) {
      diagnostic.databaseCode ??= node.code;
    }
    if (typeof node.errno === "number" && Number.isInteger(node.errno) && node.errno > 0 && node.errno < 100000) {
      diagnostic.errno ??= node.errno;
    }
    current = node.cause;
  }
  return diagnostic;
}
