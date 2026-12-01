/**
 * Curated scripts and phase-aware procedural grammar pools
 * in English (en), Español (es), and Português (pt).
 *
 * Content rules applied:
 * - Short, simple clauses (low working-memory load across long pauses)
 * - Present-tense, sensory, non-analytical phrasing
 * - Directs gentle awareness to the silent gap between words
 */

export const CURATED_SCRIPTS = {
  en: [
    {
      id: 'en-spaces',
      title: 'The Spaces Between Words',
      description: 'Inspired by Ajahn Brahm’s demonstration of effortless stillness.',
      text: `Let your shoulders drop and rest comfortably.
Just listen softly to the sound of these words.
As I speak slowly, you may begin to notice something simple.
Between each word, there is a quiet space.
Listen not only to the words, but to the silence around them.
Wait gently for the next word.
Notice how quiet the mind becomes while waiting.
Nothing to figure out.
Nothing to fix.
Just listening.
Just waiting.
Resting in the open space.
When a word arrives, let it pass.
When the silence returns, stay with it.
Awake, clear, and completely at ease.
Peaceful in this quiet moment.
Now take one soft breath and gently return.`,
    },
    {
      id: 'en-settle',
      title: 'Letting the Mind Settle',
      description: 'A gentle deceleration for a busy or restless mind.',
      text: `You do not need to stop your thoughts by force.
Simply soften your attention and listen.
Let the breath move in its own easy rhythm.
Feel the weight of your body resting right here.
Notice the pause after each sound.
The mind naturally slows when there is nowhere to rush.
Let this moment be completely ordinary.
No effort.
No hurry.
Just quiet awareness.
Space between sounds.
Space between thoughts.
Light, open, and still.
Rest here for a little while.
Softly return when you are ready.`,
    },
    {
      id: 'en-evening',
      title: 'Evening Stillness',
      description: 'Sparse, warm cues for winding down before sleep.',
      text: `The day is done.
There is nothing left to carry tonight.
Let your jaw soften and your hands rest open.
Listen to the quiet spaces growing wider.
Each pause is a soft place to land.
Let go of plans.
Let go of stories.
Only this quiet breath.
Only this gentle silence.
Warm, safe, and still.
Rest deeply.`,
    },
  ],

  es: [
    {
      id: 'es-spaces',
      title: 'Los Espacios Entre Palabras',
      description: 'Inspirado en la demostración de quietud sin esfuerzo de Ajahn Brahm.',
      text: `Deja caer los hombros y descansa cómodamente.
Solo escucha con suavidad el sonido de estas palabras.
Mientras hablo despacio, puedes notar algo muy sencillo.
Entre cada palabra, existe un espacio silencioso.
Escucha no solo las palabras, sino el silencio que las rodea.
Espera con calma la siguiente palabra.
Nota qué tranquila queda la mente mientras espera.
Nada que resolver.
Nada que cambiar.
Solo escuchar.
Solo esperar.
Descansando en el espacio abierto.
Cuando llegue una palabra, déjala pasar.
Cuando vuelva el silencio, quédate ahí.
Despierto, claro y en completa calma.
En paz en este instante silencioso.
Ahora respira suave y regresa despacio.`,
    },
    {
      id: 'es-settle',
      title: 'Dejar Que la Mente Se Asiente',
      description: 'Una desaceleración suave para una mente agitada.',
      text: `No necesitas detener tus pensamientos por la fuerza.
Simplemente suaviza tu atención y escucha.
Deja que la respiración fluya a su propio ritmo.
Siente el peso de tu cuerpo descansando aquí.
Nota la pausa después de cada sonido.
La mente se calma sola cuando no hay prisa.
Deja que este momento sea simple.
Sin esfuerzo.
Sin apuro.
Solo presencia tranquila.
Espacio entre sonidos.
Espacio entre pensamientos.
Ligero, abierto y sereno.
Descansa aquí un momento.
Regresa suavemente cuando quieras.`,
    },
    {
      id: 'es-evening',
      title: 'Quietud Nocturna',
      description: 'Guía suave y espaciada para descansar antes de dormir.',
      text: `El día ya terminó.
No queda nada por cargar esta noche.
Suaviza la mandíbula y relaja tus manos.
Escucha cómo se amplían los espacios de silencio.
Cada pausa es un lugar suave donde descansar.
Suelta los planes.
Suelta las historias.
Solo esta respiración tranquila.
Solo este silencio amable.
Cálido, seguro y quieto.
Descansa profundamente.`,
    },
  ],

  pt: [
    {
      id: 'pt-spaces',
      title: 'Os Espaços Entre as Palavras',
      description: 'Inspirado na demonstração de quietude sem esforço de Ajahn Brahm.',
      text: `Deixe os ombros caírem e descanse confortavelmente.
Apenas ouça com suavidade o som destas palavras.
Enquanto falo devagar, você pode notar algo muito simples.
Entre cada palavra, existe um espaço silencioso.
Ouça não apenas as palavras, mas o silêncio ao redor delas.
Espere com calma pela próxima palavra.
Perceba como a mente fica quieta enquanto espera.
Nada para resolver.
Nada para controlar.
Apenas ouvir.
Apenas esperar.
Descansando no espaço aberto.
Quando uma palavra chegar, deixe que passe.
Quando o silêncio voltar, permaneça nele.
Desperto, claro e completamente em paz.
Tranquilo neste instante silencioso.
Agora respire suave e retorne devagar.`,
    },
    {
      id: 'pt-settle',
      title: 'Deixando a Mente Acalmar',
      description: 'Uma desaceleração gentil para uma mente agitada.',
      text: `Você não precisa parar seus pensamentos à força.
Apenas suavize sua atenção e escute.
Deixe a respiração fluir no seu próprio ritmo.
Sinta o peso do seu corpo descansando aqui.
Perceba a pausa depois de cada som.
A mente desacelera sozinha quando não há pressa.
Deixe este momento ser simples.
Sem esforço.
Sem urgência.
Apenas presença tranquila.
Espaço entre os sons.
Espaço entre os pensamentos.
Leve, aberto e sereno.
Descanse aqui por um instante.
Retorne suavemente quando estiver pronto.`,
    },
    {
      id: 'pt-evening',
      title: 'Quietude da Noite',
      description: 'Sinais esparsos e suaves para relaxar antes de dormir.',
      text: `O dia já terminou.
Não há mais nada para carregar hoje.
Solte o maxilar e deixe as mãos relaxadas.
Ouça os espaços de silêncio ficando mais amplos.
Cada pausa é um lugar macio para repousar.
Solte os planos.
Solte as histórias.
Apenas esta respiração calma.
Apenas este silêncio gentil.
Seguro, sereno e quieto.
Descanse profundamente.`,
    },
  ],
};

/**
 * Procedural grammar pools per language.
 * Templates expand tokens like {anchor}, {cue}, {quality} without repeating adjacent ideas.
 */
export const GRAMMAR_POOLS = {
  en: {
    openingTemplates: [
      'Let {body} soften and rest {place}.',
      'Take one easy breath and listen {manner}.',
      'There is nothing you need to do right now.',
      'Allow your attention to rest {place}.',
      'Simply listen to each sound as it appears.',
    ],
    slowingTemplates: [
      'Notice the {gapWord} after each word.',
      'Wait {manner} for the next sound.',
      'Listen to the {gapWord} between these words.',
      'Let each word fade into {stillness}.',
      'Notice how {quality} the mind feels while waiting.',
      'No need to chase the next thought.',
      'Let {effort} fall away.',
    ],
    deepTemplates: [
      'Just {stillness}.',
      'Only this {gapWord}.',
      'Awake and {quality}.',
      'Resting in {stillness}.',
      'Nothing to hold.',
      'Open, {quality}, and clear.',
      'Here in this {gapWord}.',
      'Softly listening.',
    ],
    closingTemplates: [
      'Notice how effortless this quiet moment is.',
      'Take a gentle breath and carry this {stillness} with you.',
      'Softly open your eyes whenever you are ready.',
    ],
    tokens: {
      body: ['your shoulders', 'your jaw', 'your hands', 'your eyes', 'your breath'],
      place: ['right here', 'in this moment', 'where you are', 'with ease'],
      manner: ['softly', 'gently', 'without effort', 'with quiet curiosity'],
      gapWord: ['quiet space', 'gentle pause', 'open silence', 'still gap'],
      stillness: ['quiet', 'stillness', 'open space', 'calm silence'],
      quality: ['calm', 'light', 'clear', 'peaceful', 'quiet', 'settled'],
      effort: ['the hurry', 'the tension', 'the effort', 'the need to plan'],
    },
  },

  es: {
    openingTemplates: [
      'Deja que {body} se suavice {place}.',
      'Toma una respiración tranquila y escucha {manner}.',
      'No hay nada que debas resolver ahora.',
      'Permite que tu atención descanse {place}.',
      'Solo escucha cada sonido cuando aparece.',
    ],
    slowingTemplates: [
      'Nota el {gapWord} después de cada palabra.',
      'Espera {manner} el siguiente sonido.',
      'Escucha el {gapWord} entre estas palabras.',
      'Deja que cada palabra se disuelva en {stillness}.',
      'Nota qué {quality} queda la mente mientras espera.',
      'No hace falta seguir ningún pensamiento.',
      'Deja que {effort} se disuelva.',
    ],
    deepTemplates: [
      'Solo {stillness}.',
      'Únicamente este {gapWord}.',
      'Despierto y {quality}.',
      'Descansando en {stillness}.',
      'Nada que sostener.',
      'Abierto, {quality} y claro.',
      'Aquí, en este {gapWord}.',
      'Escuchando con calma.',
    ],
    closingTemplates: [
      'Nota qué sencillo es este instante de calma.',
      'Respira suave y lleva esta {stillness} contigo.',
      'Regresa despacio cuando te sientas listo.',
    ],
    tokens: {
      body: ['tu cuerpo', 'tu mandíbula', 'tu respiración', 'tu pecho', 'tu rostro'],
      place: ['justo aquí', 'en este instante', 'donde estás', 'con calma'],
      manner: ['suavemente', 'sin esfuerzo', 'con calma', 'con atención serena'],
      gapWord: ['espacio silencioso', 'breve silencio', 'espacio abierto', 'silencio amable'],
      stillness: ['la quietud', 'el silencio', 'la calma', 'el espacio abierto'],
      quality: ['sereno', 'ligero', 'claro', 'tranquilo', 'en paz'],
      effort: ['la prisa', 'la tensión', 'el esfuerzo', 'la urgencia'],
    },
  },

  pt: {
    openingTemplates: [
      'Deixe {body} relaxar {place}.',
      'Respire suavemente e ouça {manner}.',
      'Não há nada para resolver agora.',
      'Permita que sua atenção descanse {place}.',
      'Apenas escute cada som quando ele surgir.',
    ],
    slowingTemplates: [
      'Perceba o {gapWord} depois de cada palavra.',
      'Espere {manner} pelo próximo som.',
      'Ouça o {gapWord} entre estas palavras.',
      'Deixe cada palavra se dissolver em {stillness}.',
      'Perceba como a mente fica {quality} enquanto espera.',
      'Não precisa acompanhar nenhum pensamento.',
      'Deixe {effort} ir embora.',
    ],
    deepTemplates: [
      'Apenas {stillness}.',
      'Somente este {gapWord}.',
      'Desperto e {quality}.',
      'Descansando em {stillness}.',
      'Nada para segurar.',
      'Aberto, {quality} e claro.',
      'Aqui, neste {gapWord}.',
      'Ouvindo com leveza.',
    ],
    closingTemplates: [
      'Perceba como este instante de silêncio é simples.',
      'Respire devagar e leve esta {stillness} com você.',
      'Retorne suavemente quando estiver pronto.',
    ],
    tokens: {
      body: ['seu corpo', 'seus ombros', 'seu rosto', 'sua respiração', 'suas mãos'],
      place: ['bem aqui', 'neste instante', 'onde você está', 'com leveza'],
      manner: ['suavemente', 'sem esforço', 'com calma', 'com atenção serena'],
      gapWord: ['espaço silencioso', 'silêncio suave', 'espaço aberto', 'silêncio gentil'],
      stillness: ['quietude', 'silêncio', 'calma', 'espaço aberto'],
      quality: ['sereno', 'leve', 'claro', 'tranquilo', 'em paz'],
      effort: ['a pressa', 'a tensão', 'o esforço', 'a urgência'],
    },
  },
};
