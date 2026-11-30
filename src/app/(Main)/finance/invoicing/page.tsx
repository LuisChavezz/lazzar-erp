import { InvoiceStats } from "@/src/features/invoicing/components/InvoiceStats";
import { InvoiceList } from "@/src/features/invoicing/components/InvoiceList";

export default function InvoicePage() {
  return (
    <div className="w-full flex flex-col space-y-6">
      <div className="shrink-0">
        <InvoiceStats />
      </div>

      <InvoiceList />
    </div>
  );
}
