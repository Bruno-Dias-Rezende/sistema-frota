const SUPABASE_URL = 'https://biytifmizswhcxfxdmnu.supabase.co';
const SUPABASE_KEY = 'sb_publishable_9Di9tJSAyyxa2ethC-j0OQ_ZFsF_3Al';

const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const form = document.getElementById('formAbastecimento');
const lista = document.getElementById('listaAbastecimentos');

async function carregarAbastecimentos() {
  const { data, error } = await db
    .from('abastecimentos')
    .select('*')
    .order('id', { ascending: false });

  if (error) {
    console.error('Erro ao carregar:', error);
    return;
  }

  lista.innerHTML = '';

  if (data.length === 0) {
    lista.innerHTML = '<li>Nenhum abastecimento registrado ainda</li>';
    return;
  }

  data.forEach(item => {
    const li = document.createElement('li');
    li.innerHTML = `
      <span><strong>${item.placa}</strong> - ${item.litros} L</span>
      <button onclick="removerAbastecimento(${item.id})">X</button>
    `;
    lista.appendChild(li);
  });
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();

  const placa = document.getElementById('placa').value.trim().toUpperCase();
  const litros = Number(document.getElementById('litros').value);

  const { error } = await db
    .from('abastecimentos')
    .insert([{ placa, litros }]);

  if (error) {
    console.error('Erro ao salvar:', error);
    alert('Erro ao salvar no banco de dados.');
    return;
  }

  form.reset();
  carregarAbastecimentos();
});

async function removerAbastecimento(id) {
  const { error } = await db
    .from('abastecimentos')
    .delete()
    .eq('id', id);

  if (error) {
    console.error('Erro ao apagar:', error);
    return;
  }

  carregarAbastecimentos();
}

carregarAbastecimentos();