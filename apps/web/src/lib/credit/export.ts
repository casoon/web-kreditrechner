import {
  type EngineSettings,
  type ExportBundle,
  ExportBundleSchema,
  type FinancingProject,
  SCHEMA_VERSION,
  type SchedulePeriod,
} from './types.ts';

export function createExportBundle(
  projects: FinancingProject[],
  settings?: EngineSettings
): ExportBundle {
  return ExportBundleSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    app: 'web-kreditrechner',
    settings,
    projects,
  });
}

export function serializeExportBundle(
  projects: FinancingProject[],
  settings?: EngineSettings
): string {
  return JSON.stringify(createExportBundle(projects, settings), null, 2);
}

export function parseImportBundle(rawJson: string): ExportBundle {
  const parsed: unknown = JSON.parse(rawJson);
  return ExportBundleSchema.parse(parsed);
}

function formatCsvNumber(value: number): string {
  return value.toFixed(2).replace('.', ',');
}

function escapeCsvCell(value: string): string {
  if (value.includes(';') || value.includes('"') || value.includes('\n')) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

export function exportScheduleToCsv(periods: SchedulePeriod[], loanName?: string): string {
  const header = [
    'Periode',
    'Datum',
    'Darlehen',
    'Anfangsrestschuld (EUR)',
    'Sollzins (%)',
    'Zinsen (EUR)',
    'Reguläre Tilgung (EUR)',
    'Sondertilgung (EUR)',
    'Gebühren (EUR)',
    'Gesamtzahlung (EUR)',
    'Endrestschuld (EUR)',
    'Kum. Tilgung (EUR)',
    'Kum. Zinsen (EUR)',
    'Status',
    'Ereignisse',
  ].join(';');

  const rows = periods.map((p) =>
    [
      String(p.periodIndex),
      p.date,
      escapeCsvCell(loanName ?? p.loanId),
      formatCsvNumber(p.openingBalance),
      formatCsvNumber(p.nominalRate * 100),
      formatCsvNumber(p.interest),
      formatCsvNumber(p.regularRepayment),
      formatCsvNumber(p.specialRepayment),
      formatCsvNumber(p.fees),
      formatCsvNumber(p.totalPayment),
      formatCsvNumber(p.closingBalance),
      formatCsvNumber(p.cumulativeRepayment),
      formatCsvNumber(p.cumulativeInterest),
      p.isSimulated ? 'Simuliert' : 'Historisch/Bestätigt',
      escapeCsvCell(p.eventLabels.join(', ')),
    ].join(';')
  );

  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

export interface EncryptedExportPayload {
  format: 'web-kreditrechner-encrypted-v1';
  salt: string;
  iv: string;
  ciphertext: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 250000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptExportJson(plainJson: string, password: string): Promise<string> {
  const salt = new Uint8Array(new ArrayBuffer(16));
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);
  const key = await deriveAesKey(password, salt);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plainJson)
  );

  const payload: EncryptedExportPayload = {
    format: 'web-kreditrechner-encrypted-v1',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
  };
  return JSON.stringify(payload, null, 2);
}

export async function decryptExportJson(encryptedJson: string, password: string): Promise<string> {
  const payload = JSON.parse(encryptedJson) as EncryptedExportPayload;
  if (payload.format !== 'web-kreditrechner-encrypted-v1') {
    throw new Error('Unbekanntes Verschlüsselungsformat.');
  }
  const salt = base64ToBytes(payload.salt);
  const iv = base64ToBytes(payload.iv);
  const ciphertext = base64ToBytes(payload.ciphertext);
  const key = await deriveAesKey(password, salt);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  return new TextDecoder().decode(plain);
}
