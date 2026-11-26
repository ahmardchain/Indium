import { Viewer } from "@/app/components/show";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Viewer id={(await params).id} />;
}
