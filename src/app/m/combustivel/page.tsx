'use client';
import AppMotorista from '@/components/combustivel/AppMotorista';
import { motoristaApi } from '@/lib/combustivel/motorista-api';

export default function PaginaMotorista() {
  return <AppMotorista api={motoristaApi} />;
}
