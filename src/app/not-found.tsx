import Link from "next/link";
import { Shell } from "@/components/Shell";

export default function NotFound() {
  return (
    <Shell>
      <div className="center-page">
        <h1 className="title">Nothing here</h1>
        <p className="finding">The page or shared link does not exist, or it was deleted.</p>
        <Link className="btn btn-primary" href="/">
          Open a repository
        </Link>
      </div>
    </Shell>
  );
}
