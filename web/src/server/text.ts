// Token and basket names are chosen by strangers. This removes what can disguise text (control, direction-changing
// and invisible characters) and caps the length. It does NOT escape HTML: pages must still use esc(). It also does not
// stop a token from using another token's name: pages show addresses beside names.
import type { Address } from 'viem';
import { isTransportError, type Reader } from '../../../keeper/src/reader.js';

/** The last group looks like nothing but counts as letters or symbols: Hangul fillers and the empty Braille pattern. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Zl}\p{Zp}ᅟᅠㅤﾠ⠀]/gu;

export function cleanText(value: unknown, max = 40): string {
  if (typeof value !== 'string') return 'unnamed';
  const text = value.normalize('NFC').replace(HIDDEN, '').replace(/\p{M}{3,}/gu, '').replace(/\s+/g, ' ').trim();
  const chars = [...text];
  const out = chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : text;
  return out || 'unnamed';
}

const nameAbi = [
  { type: 'function', name: 'name', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'string' }] },
  { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'string' }] },
] as const;

/** A token's own name or symbol, cleaned. A call that reverts is 'unnamed'; a node that does not answer throws. */
export async function readText(reader: Reader, address: Address, fn: 'name' | 'symbol', block: bigint): Promise<string> {
  try {
    return cleanText(await reader.read({ address, abi: nameAbi, functionName: fn, blockNumber: block }), fn === 'name' ? 40 : 16);
  } catch (e) {
    if (isTransportError(e)) throw e;
    return 'unnamed';
  }
}
