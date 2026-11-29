import Link from "next/link";

export function CodeLink({ href, code }: { href: string; code: string }) {
  return (
    <Link
      href={href}
      className="text-brand-700 font-mono font-semibold whitespace-nowrap hover:underline"
    >
      {code}
    </Link>
  );
}
