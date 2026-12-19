'use client';
import Conferencia from '@/components/combustivel/Conferencia';
import { conferenciaApi } from '@/lib/combustivel/conferencia-api';

export default function PaginaConferencia() {
  return <Conferencia api={conferenciaApi} />;
}
