"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/ui/field";

type LotOption = { id: string; label: string };
type Labels = { lot: string; quantity: string; unit: string; add: string; remove: string };

/** Líneas de un despacho (lote, cantidad, unidad) que se pueden añadir y quitar. */
export function ShipmentLinesField({ lots, labels }: { lots: LotOption[]; labels: Labels }) {
  const [rows, setRows] = useState<number[]>([0]);
  const [next, setNext] = useState(1);
  return (
    <div className="space-y-3">
      {rows.map((key, i) => (
        <div key={key} className="grid items-end gap-2 sm:grid-cols-[1fr_7rem_7rem_auto]">
          <div className="space-y-1">
            <label htmlFor={`sl-lot-${key}`} className="block text-xs font-medium text-slate-700">
              {labels.lot} {i + 1}
            </label>
            <select
              id={`sl-lot-${key}`}
              name="lineLotId"
              required
              className={inputClass}
              defaultValue=""
            >
              <option value="" disabled>
                —
              </option>
              {lots.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor={`sl-qty-${key}`} className="block text-xs font-medium text-slate-700">
              {labels.quantity}
            </label>
            <input
              id={`sl-qty-${key}`}
              name="lineQuantity"
              type="number"
              step="any"
              min={0}
              required
              className={inputClass}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={`sl-unit-${key}`} className="block text-xs font-medium text-slate-700">
              {labels.unit}
            </label>
            <input
              id={`sl-unit-${key}`}
              name="lineUnit"
              required
              maxLength={30}
              className={inputClass}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={rows.length === 1}
            onClick={() => setRows((r) => r.filter((k) => k !== key))}
          >
            {labels.remove}
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setRows((r) => [...r, next]);
          setNext((n) => n + 1);
        }}
      >
        {labels.add}
      </Button>
    </div>
  );
}
