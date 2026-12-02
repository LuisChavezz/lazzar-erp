import { AccountsReceivableView } from "@/src/features/accounts-receivable/components/AccountsReceivableView";

export default function AccountsReceivablePage() {
  return (
    <div className="w-full flex flex-col space-y-6">
      <p className="text-slate-500 dark:text-slate-400 mt-1">
        Control y seguimiento de cuentas por cobrar a clientes.
      </p>

      <AccountsReceivableView />
    </div>
  );
}

