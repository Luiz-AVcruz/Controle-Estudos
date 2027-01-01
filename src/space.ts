import { createContext, useContext } from 'react';

export type Space = 'study' | 'work';

export const spaces: Record<Space, string> = { study: 'Estudo', work: 'Trabalho' };

/** A tela escreve o texto do estudo e o Trabalho troca a frase inteira, porque o gênero muda junto. */
const work = {
  Estudo: 'Trabalho',
  Estudos: 'Trabalho',
  estudo: 'trabalho',
  Estudado: 'Trabalhado',
  estudado: 'trabalhado',
  estudados: 'trabalhados',
  'Tempo estudado': 'Tempo trabalhado',
  'Dias de estudo': 'Dias de trabalho',
  'Estudo registrado': 'Trabalho registrado',
  'Estudo planejado': 'Trabalho planejado',
  'Estudo por dia': 'Trabalho por dia',
  'Estudo por semana': 'Trabalho por semana',
  'Sem estudo': 'Nenhum tempo',
  'Nenhum estudo registrado no período.': 'Nenhum tempo registrado no período.',
  'Inclui estudo feito em outra data.': 'Inclui trabalho feito em outra data.',
  'Meta de estudo': 'Meta de trabalho',
  'Metas de estudo': 'Metas de trabalho',
  'O estudo de': 'O trabalho em',
  'O tempo estudado': 'O tempo trabalhado',
  'O que você estudou?': 'O que você fez?',
  'Quanto tempo você já estudou?': 'Quanto tempo você já trabalhou?',
  'Já comecei a estudar': 'Já comecei a trabalhar',
  'Minutos estudados nesse trecho': 'Minutos trabalhados nesse trecho',
  'Finalize a sessão aberta para estudar nesta data.': 'Finalize a sessão aberta para trabalhar nesta data.',
  'Finalize a sessão em Estudo para corrigir o tempo.': 'Finalize a sessão em Trabalho para corrigir o tempo.',
  'Abrir em Estudo': 'Abrir em Trabalho',
  'Ao ocultar, a lista do dia aparece em Estudo.': 'Ao ocultar, a lista do dia aparece em Trabalho.',
  'Revisão de estudo': 'Revisão de trabalho',
  'Hora de estudar': 'Hora de trabalhar',
  'Horário de estudo': 'Horário de trabalho',
  'Adicionar horário de estudo': 'Adicionar horário de trabalho',

  Matéria: 'Projeto',
  Matérias: 'Projetos',
  'Nova matéria': 'Novo projeto',
  'Renomear matéria': 'Renomear projeto',
  'Arquivar matéria?': 'Arquivar projeto?',
  'Selecionar matéria': 'Selecionar projeto',
  'Trocar matéria': 'Trocar projeto',
  'Trocar matéria…': 'Trocar projeto…',
  'Próxima matéria:': 'Próximo projeto:',
  'Comparar matérias': 'Comparar projetos',
  'Matérias do dia': 'Projetos do dia',
  'Matérias e metas': 'Projetos e metas',
  'Metas por matéria': 'Metas por projeto',
  'Tempo por matéria': 'Tempo por projeto',
  'matéria arquivada': 'projeto arquivado',
  'matérias arquivadas': 'projetos arquivados',
  'matéria sem estudo nem meta': 'projeto sem tempo nem meta',
  'matérias sem estudo nem meta': 'projetos sem tempo nem meta',
  'movida para a posição': 'movido para a posição',
  'Adicione uma matéria para começar a cronometrar.': 'Adicione um projeto para começar a cronometrar.',
  'Adicione uma matéria para criar exercícios.': 'Adicione um projeto para criar tarefas.',
  'Adicione uma matéria na tela Estudo para começar o acompanhamento.':
    'Adicione um projeto na tela Trabalho para começar o acompanhamento.',
  'As metas da matéria terminam hoje e os exercícios pendentes saem do plano. Ao reativar, defina tudo de novo.':
    'As metas do projeto terminam hoje e as tarefas pendentes saem do plano. Ao reativar, defina tudo de novo.',

  Exercício: 'Tarefa',
  Exercícios: 'Tarefas',
  exercício: 'tarefa',
  'Novo exercício': 'Nova tarefa',
  'Editar exercício': 'Editar tarefa',
  'Mover exercício': 'Mover tarefa',
  'Excluir exercício?': 'Excluir tarefa?',
  'Reaproveitar exercício': 'Reaproveitar tarefa',
  'Selecionar exercício': 'Selecionar tarefa',
  'Exercício atual': 'Tarefa atual',
  'Sem exercício': 'Sem tarefa',
  'Neste exercício': 'Nesta tarefa',
  'Por exercício': 'Por tarefa',
  'Histórico por exercício': 'Histórico por tarefa',
  'Tempo por exercício': 'Tempo por tarefa',
  'Nenhum exercício planejado.': 'Nenhuma tarefa planejada.',
  'Nenhum exercício registrado.': 'Nenhuma tarefa registrada.',
  'Nenhum exercício com tempo ou conclusão no período.': 'Nenhuma tarefa com tempo ou conclusão no período.',
  'Marcar concluído': 'Marcar concluída',
  'Concluído em': 'Concluída em',
  'Concluído no período': 'Concluída no período',
  tentado: 'tentada',
  tentados: 'tentadas',
  concluído: 'concluída',
  concluídos: 'concluídas',
};

export type Say = (text: keyof typeof work) => string;

export const speech: Record<Space, Say> = { study: (text) => text, work: (text) => work[text] };

export const SpaceContext = createContext<Space>('study');

export const useSay = () => speech[useContext(SpaceContext)];
