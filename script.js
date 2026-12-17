// 1. Carrega a lista salva no navegador (ou começa uma lista vazia [] se não houver nada)
let abastecimentos = JSON.parse(localStorage.getItem('abastecimentos')) || [];

// 2. Assim que a página abre, mostra os registros já salvos
mostrarLista();

// 3. Função chamada quando o usuário clica no botão "Salvar Abastecimento"
function registrar() {
  const inputPlaca = document.getElementById('placa');
  const inputLitros = document.getElementById('litros');
  const msg = document.getElementById('mensagem');

  const placa = inputPlaca.value.trim().toUpperCase();
  const litros = inputLitros.value;

  if (!placa || !litros) {
    msg.style.color = 'red';
    msg.innerText = 'Preencha a placa e os litros!';
    return;
  }

  // Cria um objeto com os dados do abastecimento e a data de hoje
  const novoRegistro = {
    placa: placa,
    litros: Number(litros),
    data: new Date().toLocaleString('pt-BR')
  };

  // Adiciona na lista
  abastecimentos.unshift(novoRegistro); // unshift coloca o mais recente no topo

  // Salva a lista atualizada no navegador (convertendo para texto JSON)
  localStorage.setItem('abastecimentos', JSON.stringify(abastecimentos));

  // Atualiza a lista na tela
  mostrarLista();

  // Feedback e limpeza dos campos
  msg.style.color = 'green';
  msg.innerText = `Registrado: ${placa} (${litros} L)`;
  inputPlaca.value = '';
  inputLitros.value = '';
  inputPlaca.focus();
}

// 4. Função para desenhar os itens da lista dentro do HTML
function mostrarLista() {
  const listaUl = document.getElementById('lista-abastecimentos');
  listaUl.innerHTML = ''; // Limpa antes de redesenhar

  if (abastecimentos.length === 0) {
    listaUl.innerHTML = '<li class="vazio">Nenhum abastecimento registrado ainda.</li>';
    return;
  }

  // Percorre cada item da lista e cria um <li>
  abastecimentos.forEach((item, index) => {
    const li = document.createElement('li');
    li.innerHTML = `
      <div>
        <strong>${item.placa}</strong> — ${item.litros} L
        <div class="data">${item.data}</div>
      </div>
      <button class="btn-excluir" onclick="excluir(${index})">X</button>
    `;
    listaUl.appendChild(li);
  });
}

// 5. Função para apagar um registro específico
function excluir(index) {
  abastecimentos.splice(index, 1); // Remove 1 item naquela posição
  localStorage.setItem('abastecimentos', JSON.stringify(abastecimentos));
  mostrarLista();
}