import Link from "next/link";
import { ErrorPanel } from "@/components/ErrorPanel";
import { Shell } from "@/components/Shell";

export default function NotFound() {
  return (
    <Shell>
      <div className="page-head" />
      <ErrorPanel title="Page not found" message="This page or shared link does not exist, or it was deleted." examples>
        <Link className="btn btn-primary" href="/">
          Open a repository
        </Link>
      </ErrorPanel>
    </Shell>
  );
}
