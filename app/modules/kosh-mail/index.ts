import { requireOptionalNativeModule } from "expo-modules-core";
import type { Wire } from "../../src/lib/imap";

const native = requireOptionalNativeModule<{
  open(): Promise<number>; send(id: number, data: Uint8Array): Promise<void>; receive(id: number): Promise<Uint8Array>; close(id: number): Promise<void>;
}>("KoshMail");

export const mailSupported = () => !!native;
/** A TLS line to Gmail's mail server. The address is fixed in the native part. */
export async function openGmail(): Promise<Wire> {
  if (!native) throw new Error("This build of Kozu cannot read mail.");
  const id = await native.open();
  return { send: (b) => native.send(id, b), receive: () => native.receive(id), close: () => native.close(id).catch(() => {}) };
}
