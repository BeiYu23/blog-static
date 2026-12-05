/**
 * Rehype plugin that encrypts an entire post body before it is serialized.
 *
 * MUST run as the LAST rehype plugin (after rehypeEncryptedBlock) so all rendering — Shiki, KaTeX,
 * nested encrypted blocks — is already applied.
 *
 * Trigger:
 *   `keyRef: <name>`  → use the key in `BLOGIFY_KEY_<NAME>`
 *   `encrypted: true` → use the default key
 *   `password: ...`   → legacy, the key is in the frontmatter (discouraged; that is a committed secret)
 *
 * The key never reaches the output: it is read from the environment at build time, used to derive an
 * AES-256-GCM key, and dropped. What ships is a single container carrying ciphertext plus the
 * parameters a browser needs to reverse it.
 *
 * Why the parameters travel with the ciphertext: the algorithm, iteration count and salt have to be
 * known to decrypt, and hard-coding them in the client means an old post stops opening the day the
 * defaults change. Putting them in the container makes each post self-describing and lets the client
 * pick the right routine from `data-alg`.
 */
import type { Root } from 'hast';
import { toHtml } from 'hast-util-to-html';
import type { VFile } from 'vfile';
import { PBKDF2_ITERATIONS } from '../crypto/constants';
import { encryptContent } from '../crypto/encrypt';
import { resolveKey } from '../crypto/keys';

interface AstroFrontmatter {
  keyRef?: string;
  encrypted?: boolean;
  /** @deprecated literal key in frontmatter */
  password?: string;
}

/** Identifier written into `data-alg`; the client switches on it. */
export const ALG_PBKDF2_AES_GCM = 'PBKDF2-SHA256/AES-256-GCM';

export function rehypeEncryptedPost() {
  return async (tree: Root, file: VFile) => {
    const frontmatter = (file.data as { astro?: { frontmatter?: AstroFrontmatter } }).astro?.frontmatter;
    if (!frontmatter) return;

    const { keyRef, encrypted, password } = frontmatter;
    if (!encrypted && !keyRef && !password) return;

    // Legacy literal password wins if present, so existing posts keep working unchanged.
    const key = password ?? resolveKey(keyRef).key;

    const html = toHtml(tree, { allowDangerousHtml: true });
    const { cipher, iv, salt } = await encryptContent(html, key);

    tree.children = [
      {
        type: 'element',
        tagName: 'div',
        properties: {
          className: ['encrypted-post'],
          'data-alg': ALG_PBKDF2_AES_GCM,
          'data-iter': String(PBKDF2_ITERATIONS),
          'data-cipher': cipher,
          'data-iv': iv,
          'data-salt': salt,
          'data-pagefind-ignore': '',
        },
        children: [],
      },
    ];
  };
}
