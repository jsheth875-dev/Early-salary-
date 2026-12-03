/**
 * One receipt format for every transaction (V2): bill payments, early salary, expenses,
 * withdrawals, top-ups, card payments. Builds a printable HTML page from the server record
 * (GET /api/v2/receipt/{kind}/{id}) and downloads / shares it as a PDF.
 */
import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { shareText } from './shareFile';

export type ReceiptData = {
  id: string;
  kind: string;
  title: string;
  amount: number;
  direction: 'in' | 'out';
  status: string;
  date: string;
  reference: string;
  fields: { label: string; value: string }[];
  generated_at?: string;
};

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const inr = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function receiptHtml(r: ReceiptData, holder?: { name?: string; id?: string }): string {
  const rows = r.fields.map((f) => `<tr><td>${esc(f.label)}</td><td>${esc(f.value)}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box}body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;margin:0;padding:28px;color:#18261A;background:#fff}
.card{max-width:560px;margin:0 auto;border:1px solid #E3EDD9;border-radius:18px;overflow:hidden}
.top{background:linear-gradient(135deg,#5E8F41,#2C4620);color:#fff;padding:22px 24px}
.brand{font-size:13px;font-weight:700;letter-spacing:.6px;opacity:.85;text-transform:uppercase}
.amt{font-size:30px;font-weight:800;margin:10px 0 4px}.sub{font-size:13px;opacity:.9}
.badge{display:inline-block;margin-top:10px;background:#E6F3D8;color:#2C4620;border-radius:99px;padding:4px 10px;font-size:11px;font-weight:800}
table{width:100%;border-collapse:collapse}td{padding:11px 24px;border-bottom:1px solid #EEF3E8;font-size:13px}td:first-child{color:#566656}td:last-child{text-align:right;font-weight:700}
.foot{padding:16px 24px;font-size:11px;color:#93A293;line-height:1.5}
</style></head><body><div class="card">
<div class="top"><div class="brand">Advance Money · Payment receipt</div>
<div class="amt">${esc(inr(r.amount))}</div><div class="sub">${esc(r.title)}</div>
<span class="badge">${esc(r.status.replace(/_/g, ' ').toUpperCase() || 'RECORDED')}</span></div>
<table>${holder?.name ? `<tr><td>Account holder</td><td>${esc(holder.name)}</td></tr>` : ''}${holder?.id ? `<tr><td>Customer ID</td><td>${esc(holder.id)}</td></tr>` : ''}${rows}</table>
<div class="foot">Receipt generated on ${esc(new Date(r.generated_at || Date.now()).toLocaleString('en-IN'))} from the transaction record.<br>
This is a computer-generated receipt and needs no signature. For help, raise a support ticket in the app with reference ${esc(r.reference)}.</div>
</div></body></html>`;
}

export async function downloadReceipt(r: ReceiptData, holder?: { name?: string; id?: string }): Promise<void> {
  const html = receiptHtml(r, holder);
  if (Platform.OS === 'web') {
    await Print.printAsync({ html });
    return;
  }
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Receipt', UTI: 'com.adobe.pdf' });
  }
}

export async function shareReceiptText(r: ReceiptData): Promise<void> {
  const lines = [`${r.title}`, `${inr(r.amount)} · ${r.status.replace(/_/g, ' ')}`, `Ref: ${r.reference}`, `Date: ${new Date(r.date || Date.now()).toLocaleString('en-IN')}`];
  await shareText('Payment receipt', lines.join('\n'));
}
