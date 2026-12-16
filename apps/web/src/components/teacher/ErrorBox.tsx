export function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
      {children}
    </div>
  );
}
