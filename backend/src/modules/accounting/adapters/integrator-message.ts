/**
 * Why an integrator refused a document. It says so in the answer's body
 * ("GONDERICI ETIKETI HATALI"), while the error itself only reads "Request
 * failed with status code 422". Bodies differ per integrator (NES: message +
 * errors[].detail / invalidFields[].description; Nilvera: Message +
 * Errors[].Description/Detail), so every known spot is read.
 */
export function integratorMessage(err: any): string {
  const body = err?.response?.data;
  if (body && typeof body === "object") {
    const rows = body.errors ?? body.Errors ?? body.invalidFields ?? [];
    const details = (Array.isArray(rows) ? rows : [])
      .map(
        (e: any) =>
          e?.detail || e?.Detail || e?.description || e?.Description || "",
      )
      .filter(Boolean);
    const parts = [...new Set([body.message ?? body.Message, ...details])];
    const text = parts.filter(Boolean).join(": ");
    if (text) return text.slice(0, 500);
  }
  return String(err?.message ?? err).slice(0, 500);
}
