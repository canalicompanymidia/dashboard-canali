import { DocumentosLista } from '@/components/admin/documentos-lista'
import { getDocumentCategories } from '@/lib/data'

export const dynamic = 'force-dynamic'

export default async function AdminDocumentsPage() {
  const categories = await getDocumentCategories()
  return <DocumentosLista categories={categories} />
}
