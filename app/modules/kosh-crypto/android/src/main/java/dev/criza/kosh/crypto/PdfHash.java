package dev.criza.kosh.crypto;

import java.security.MessageDigest;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * The slow part of checking a password on a PDF with AES-256 (PDF 2.0, revision 6): the same bytes as pdfHash in
 * lib/crypto.ts, on Android's own fast ciphers, so trying a list of passwords does not hold up the screen.
 */
public final class PdfHash {
  private PdfHash() {}

  public static byte[] revision6(byte[] password, byte[] salt, byte[] user) throws Exception {
    MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
    MessageDigest sha384 = MessageDigest.getInstance("SHA-384");
    MessageDigest sha512 = MessageDigest.getInstance("SHA-512");
    Cipher aes = Cipher.getInstance("AES/CBC/NoPadding");
    sha256.update(password);
    sha256.update(salt);
    byte[] k = sha256.digest(user);
    int last = 0;
    for (int i = 0; i < 64 || last > i - 32; i++) {
      int one = password.length + k.length + user.length;
      byte[] many = new byte[one * 64];
      System.arraycopy(password, 0, many, 0, password.length);
      System.arraycopy(k, 0, many, password.length, k.length);
      System.arraycopy(user, 0, many, password.length + k.length, user.length);
      for (int n = 1; n < 64; n++) System.arraycopy(many, 0, many, n * one, one);
      aes.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(k, 0, 16, "AES"), new IvParameterSpec(k, 16, 16));
      byte[] e = aes.doFinal(many);
      int sum = 0;
      for (int n = 0; n < 16; n++) sum += e[n] & 255;
      k = (sum % 3 == 0 ? sha256 : sum % 3 == 1 ? sha384 : sha512).digest(e);
      last = e[e.length - 1] & 255;
    }
    return Arrays.copyOf(k, 32);
  }
}
