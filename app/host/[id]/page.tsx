import { Host } from "@/app/components/show";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Host id={(await params).id} />;
}
