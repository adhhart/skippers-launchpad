// Pinata (IPFS) uploads for token images + metadata.
//
// The user's Pinata JWT lives ONLY in this browser's localStorage
// (key `skippers-launchpad:pinata-jwt`). It is sent ONLY to
// https://api.pinata.cloud, never logged, never written to any file,
// env, or commit. There is no backend in this app, so there is nowhere
// else for it to go.
//
// Endpoints verified against the Pinata docs (docs.pinata.cloud) and
// probed live 2026-11-29: both accept browser CORS requests (the
// preflight returns Access-Control-Allow-Origin for the caller's origin
// and allows the `authorization` header), and both return 401 without a
// JWT, which confirms the endpoints exist.
//   POST /pinning/pinFileToIPFS  — multipart/form-data, field `file`
//   POST /pinning/pinJSONToIPFS  — JSON body { pinataContent, ... }
// Both return { IpfsHash, PinSize, Timestamp } on success.

const PINATA_API = 'https://api.pinata.cloud';
const JWT_STORAGE_KEY = 'skippers-launchpad:pinata-jwt';

export function getSavedPinataJwt(): string {
  try {
    return localStorage.getItem(JWT_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function savePinataJwt(jwt: string): void {
  try {
    localStorage.setItem(JWT_STORAGE_KEY, jwt.trim());
  } catch {
    // Private mode / storage disabled: the key just won't persist.
  }
}

export function clearPinataJwt(): void {
  try {
    localStorage.removeItem(JWT_STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}

export interface PinataPinResult {
  cid: string;
  size: number;
}

function pinataErrorMessage(body: unknown, fallback: string): string {
  // Pinata error shape: { error: { reason: string, details?: string } }
  if (body && typeof body === 'object') {
    const err = (body as { error?: unknown }).error;
    if (typeof err === 'string') return err;
    if (err && typeof err === 'object') {
      const reason = (err as { reason?: unknown }).reason;
      const details = (err as { details?: unknown }).details;
      if (typeof reason === 'string') return details ? `${reason}: ${details}` : reason;
    }
    const message = (body as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return fallback;
}

async function parsePinResponse(res: Response): Promise<PinataPinResult> {
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(pinataErrorMessage(body, `Pinata request failed (HTTP ${res.status}).`));
  }
  const cid = (body as { IpfsHash?: unknown })?.IpfsHash;
  if (typeof cid !== 'string' || !cid) {
    throw new Error('Pinata returned no CID.');
  }
  const size = (body as { PinSize?: unknown })?.PinSize;
  return { cid, size: typeof size === 'number' ? size : 0 };
}

/** Pin a file to IPFS. `file` must already be validated by the caller. */
export async function pinFileToIPFS(jwt: string, file: File): Promise<PinataPinResult> {
  const form = new FormData();
  form.append('file', file, file.name);
  form.append('pinataMetadata', JSON.stringify({ name: file.name }));
  form.append('pinataOptions', JSON.stringify({ cidVersion: 1 }));
  // Do NOT set Content-Type here: the browser adds the multipart boundary.
  const res = await fetch(`${PINATA_API}/pinning/pinFileToIPFS`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}` },
    body: form,
  });
  return parsePinResponse(res);
}

/** Pin a JSON object to IPFS. */
export async function pinJSONToIPFS(
  jwt: string,
  content: Record<string, unknown>,
  name: string,
): Promise<PinataPinResult> {
  const res = await fetch(`${PINATA_API}/pinning/pinJSONToIPFS`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      pinataContent: content,
      pinataMetadata: { name },
      pinataOptions: { cidVersion: 1 },
    }),
  });
  return parsePinResponse(res);
}
