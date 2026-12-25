export interface PackedOtaResult {
  zipPath: string;
  manifestPath: string;
  manifest: {
    version: string;
    minNativeVersion: string;
    url: string;
    checksum: string;
    signature: string;
    notes: { ar: string; en: string };
  };
  entryNames: string[];
  zipBytes: number;
}

export interface VerifiedOtaResult {
  ok: boolean;
  manifest: PackedOtaResult['manifest'];
  actualSha256: string;
  entryNames: string[];
  hasRootIndex: boolean;
  hasBackslash: boolean;
  hasNestedOta: boolean;
  checksumMatches: boolean;
  signatureValid: boolean;
}

export function packOtaBundle(options?: {
  pkgPath?: string;
  distDir?: string;
  outOtaDir?: string;
  mirrorToDist?: boolean;
  version?: string;
  minNativeVersion?: string;
  baseUrl?: string;
  signingPrivateKeyHex?: string;
  silentUnsignedWarning?: boolean;
}): PackedOtaResult;

export function verifyOtaBundleOnDisk(options?: {
  distDir?: string;
  otaDir?: string;
  publicKeyHex?: string;
}): VerifiedOtaResult;

export function testPackAndVerifyOta(baseUrl?: string): {
  usedRealDist: boolean;
  packed: PackedOtaResult;
  verified: VerifiedOtaResult;
  publicKeyHex: string;
};
