
import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceAssistant } from '../src/services/whatsapp/assistant.js';
import { intent, visitDate, visitTime } from '../src/services/whatsapp/intent.js';

const settings = { despedida:'Gracias',max_resultados:1,sin_disponibilidad:'Sin opciones' };
const house = {id:'23',nombre_publico:'Casa C Doria',precio:'8500',ubicacion_publica:'Doria',requisitos:'Identificación'};
const second = {id:'24',nombre_publico:'Casa Norte',precio:'9500'};
function scenario(overrides={}) {
  let state = {paso:'inicio',datos:{}};
  const catalog = {
    find: async (type,after,limit,min,max) => type==='casa' ? [house,second].filter((row)=>Number(row.id)>Number(after)
      && (min==null || +row.precio>=min) && (max==null || +row.precio<=max)).slice(0,limit) : [],
    get: async (id) => [house,second].find((row)=>row.id===id),
    today: async () => '2026-12-13', future: async () => true,
    hasPhotos: async (id) => id===house.id,
    ...overrides,
  };
  return async (text) => {
    const next = await advanceAssistant(text,state,settings,catalog);
    state = {paso:next.step,datos:next.data};
    return next;
  };
}

test('saludo, números contextuales, categorías, presupuesto, paginación y acciones dinámicas',async () => {
  const go = scenario();
  assert.match((await go('hola')).text,/buenos días|buenas tardes|buenas noches/i);
  assert.match((await go('1')).text,/Casa C Doria/);
  assert.match((await go('más')).text,/Casa Norte/);
  assert.match((await go('página anterior')).text,/Casa C Doria/);
  assert.match((await go('hola')).text,/número.*lista/i);
  const detail = await go('1');
  assert.equal(detail.step,'detalle');
  assert.equal(detail.photoUnit,undefined);
  assert.equal((await go('1')).photoUnit,house.id);
  assert.match((await go('requisitos')).text,/Identificación/);
  assert.match((await go('atrás')).text,/Casa C Doria/);
  assert.match((await go('menú')).text,/Habitación/);
  assert.match((await go('Busco casas hasta $9,000')).text,/Casa C Doria/);
  assert.doesNotMatch((await go('1')).text,/Casa Norte/);
  assert.match((await go('Necesito un cuarto')).text,/Sin opciones/);
  assert.equal((await go('Quiero hablar con una persona')).human,true);
});

test('la visita requiere una acción explícita y los borradores antiguos pasan al calendario',async () => {
  const url='https://buildings.example/visita/token';
  let links=0;
  const catalog={get:async ()=>house,link:async ()=>{links++;return url;}};
  const go=scenario(catalog);
  await go('busco una casa');
  const detail=await go('1');
  assert.equal(detail.step,'detalle');
  assert.equal(links,0);
  const result=await go('Agendar cita');
  assert.match(result.text,/buildings\.example\/visita/);
  assert.equal(result.step,'detalle');
  assert.equal(links,1);
  const legacy=await advanceAssistant('hola',{paso:'nombre',datos:{id:house.id}},settings,catalog);
  assert.match(legacy.text,/buildings\.example\/visita/);
  const noExtras=scenario({hasPhotos:async ()=>false});
  await noExtras('busco una casa');
  await noExtras('más');
  const bare=await noExtras('1');
  assert.doesNotMatch(bare.text,/Ver fotos|Requisitos de renta/);
});

test('disponibilidad revalidada y entradas ambiguas o inválidas',async () => {
  const go = scenario({get:async ()=>null});
  await go('casa');
  assert.match((await go('1')).text,/ya no (?:está|se encuentra) disponible/);
  assert.equal(intent('¿Hay casas o locales?').action,'aclarar');
  assert.equal(visitDate('próximo sábado','2026-12-13'),'2026-12-19');
  assert.equal(visitDate('2026-02-31','2026-02-01'),null);
  assert.equal(visitTime('13 pm'),null);
});

test('Mis visitas permite elegir un folio y pedir su enlace desde WhatsApp',async () => {
  const go=scenario({
    visits:async()=>[{id:'40',inmueble:'Casa A',fecha:'2026-12-16',hora:'10:00'},{id:'41',inmueble:'Casa B',fecha:'2026-12-17',hora:'11:00'}],
    manageVisit:async id=>`https://buildings.example/visita/token-${id}`,
  });
  assert.match((await go('menú')).text,/5\..*Mis visitas/);
  assert.equal((await go('5')).step,'elegir_visita');
  assert.match((await go('2')).text,/token-41/);
  assert.equal((await go('quiero cancelar mi cita')).step,'elegir_visita');
  assert.equal(intent('quiero agendar una visita').action,'visita');
});

test('permite pedir fotos desde el listado y explica cómo reiniciar el flujo',async () => {
  const footer = /escribe \*?menú/i;
  const go = scenario({find:async () => [house,second]});
  assert.equal((await go('hola')).step,'inicio');
  const listing = await go('casa');
  assert.match(listing.text,/escribe [«*]?fotos/i);
  assert.match(listing.text,footer);
  const photos = await go('fotos');
  assert.equal(photos.photoUnit,house.id);
  assert.match(photos.text,/Ver (?:fotos|fotografías)/);
  assert.match(photos.text,/menú principal/i);
  assert.equal((await go('reiniciar')).step,'inicio');
  assert.equal((await go('salir')).step,'final_conversacional');
  const transferred = await go('asesor');
  assert.equal(transferred.human,true);
  assert.doesNotMatch(transferred.text,footer);

  const catalog = { get:async (id) => id === second.id ? second : null, hasPhotos:async () => true };
  const choose = await advanceAssistant('fotos',{paso:'inmueble',datos:{ids:[house.id,second.id]}},settings,catalog);
  assert.match(choose.text,/Responde con (?:su|el) número/);
  assert.equal(choose.photoUnit,undefined);
  const other = await advanceAssistant('2',{paso:choose.step,datos:choose.data},settings,catalog);
  assert.equal(other.photoUnit,second.id);
});
