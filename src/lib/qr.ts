// QR fisso al muro: è un link alla pagina Entra, https://<sito>/app/entra?q=<32 caratteri esadecimali>
export const FIXED_QR = /^https?:\/\/[^/]+\/app\/entra\/?\?q=([0-9a-f]{32})$/i

export function fixedQrCode(text: string): string | null {
  return text.trim().match(FIXED_QR)?.[1].toLowerCase() ?? null
}
