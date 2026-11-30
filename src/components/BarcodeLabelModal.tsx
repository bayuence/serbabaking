import { useEffect, useRef, useState } from 'preact/hooks';
import JsBarcode from 'jsbarcode';
import { Icon } from './Icon';
import { formatRupiah } from '../lib/format';

interface BarcodeLabelModalProps {
  open: boolean;
  onClose: () => void;
  productName: string;
  barcode: string;
  sellPrice: number;
  unitName: string;
}

export function BarcodeLabelModal({
  open,
  onClose,
  productName,
  barcode,
  sellPrice,
  unitName,
}: BarcodeLabelModalProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [copies, setCopies] = useState(4);

  useEffect(() => {
    if (!open || !svgRef.current || !barcode) return;
    try {
      JsBarcode(svgRef.current, barcode, {
        format: 'CODE128',
        width: 1.8,
        height: 44,
        displayValue: true,
        fontSize: 12,
        margin: 4,
      });
    } catch {
      // Abaikan jika barcode tidak valid
    }
  }, [open, barcode]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-lg shadow-xl overflow-hidden max-h-[90dvh] overflow-y-auto">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between no-print">
          <h3 className="text-lg font-bold text-stone-900">Cetak Label Barcode</h3>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 cursor-pointer"
            aria-label="Tutup"
          >
            <Icon name="close" className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 no-print">
            <label className="text-sm font-medium text-stone-700">Jumlah salinan:</label>
            <input
              type="number"
              min={1}
              max={24}
              value={copies}
              onInput={(e) => setCopies(Math.max(1, Math.min(24, Number((e.target as HTMLInputElement).value) || 1)))}
              className="w-24 min-h-[44px] px-3 rounded-lg border border-stone-300 text-center font-semibold"
            />
          </div>

          <div className="border border-dashed border-stone-300 rounded-xl p-4 bg-stone-50">
            <div className="grid grid-cols-2 gap-3">
              {Array.from({ length: copies }).map((_, idx) => (
                <div
                  key={idx}
                  className="bg-white border border-stone-200 rounded-lg p-2.5 text-center flex flex-col items-center justify-center"
                >
                  <div className="text-xs font-bold text-stone-900 line-clamp-1">{productName}</div>
                  <div className="text-xs font-semibold text-amber-800 mb-1">
                    {formatRupiah(sellPrice)} / {unitName}
                  </div>
                  {idx === 0 ? (
                    <svg ref={svgRef} className="max-w-full h-auto" />
                  ) : (
                    <BarcodeClone code={barcode} />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="px-5 py-4 border-t border-stone-200 flex justify-end gap-2 no-print">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border border-stone-300 text-stone-700 font-semibold text-sm hover:bg-stone-100 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[44px] px-5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-semibold text-sm flex items-center gap-2 cursor-pointer"
          >
            <Icon name="printer" className="w-4 h-4" />
            <span>Cetak Sekarang</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function BarcodeClone({ code }: { code: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current || !code) return;
    try {
      JsBarcode(ref.current, code, {
        format: 'CODE128',
        width: 1.8,
        height: 44,
        displayValue: true,
        fontSize: 12,
        margin: 4,
      });
    } catch {
      // Abaikan
    }
  }, [code]);
  return <svg ref={ref} className="max-w-full h-auto" />;
}
