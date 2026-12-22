export type Encoder = (options: Record<string, unknown>, drawing: unknown) => string;
export function drawingSVG(): unknown;
export const qrcode: Encoder, pdf417: Encoder, azteccode: Encoder, datamatrix: Encoder, code128: Encoder, code39: Encoder, code93: Encoder,
  ean13: Encoder, ean8: Encoder, upca: Encoder, upce: Encoder, itf14: Encoder, rationalizedCodabar: Encoder;
