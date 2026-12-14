
# Asistente de WhatsApp y bandeja de atención

El asistente utiliza reglas conversacionales y guarda el contexto y el estado de atención por contacto en PostgreSQL. El catálogo solo muestra unidades desocupadas con ficha comercial autorizada. La foto, los requisitos y las características se comparten cuando constan en el catálogo. Una visita se registra como pendiente después de recibir la confirmación del cliente.

## Instalación y arranque

Desde la raíz del proyecto:

```powershell
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
npm.cmd --prefix backend run migrate:whatsapp
```

En dos terminales:

```powershell
npm.cmd --prefix backend run dev
npm.cmd --prefix frontend run dev
```

En Ubuntu usa `npm` en lugar de `npm.cmd`. Para producción, aplica las migraciones antes de iniciar el backend con `npm run start` y compila el frontend con `npm run build`. Si hay un proxy inverso, debe dirigir `/api/whatsapp/realtime` al backend, incluyendo solicitudes HTTP y conexiones WebSocket. Conserva el volumen del perfil de WhatsApp y de las fotos comerciales.

- `004_whatsapp_atencion.sql` agrega estados, fechas de atención, clasificación y estado de envío, y auditoría. Conserva los estados anteriores.
- `005_whatsapp_adjuntos.sql` agrega la foto de perfil opcional y la referencia de mensajes a fotos comerciales.

Buildings recibe los chats individuales que escriben a la cuenta vinculada. Los grupos, estados y canales se ignoran.

## Prueba desde Buildings

1. Abre **WhatsApp** y comprueba que la cuenta est? conectada. En **Asistente de WhatsApp ? Asistente**, activa las respuestas autom?ticas.
2. Para solicitar visitas mediante el calendario p?blico, configura la URL y los horarios siguiendo la [gu?a de agenda](AGENDA.md).
3. Escribe «quiero hablar con una persona». Verifica que llegue un solo aviso, que aumente el contador lateral y que el contacto aparezca en **Conversaciones → En espera de asesor**. Envía «hola» y «menú» desde el mismo contacto. Ambos deben aparecer en el historial sin respuesta automática.
4. En Buildings, abre la conversación y pulsa **Tomar conversación**. Confirma que desaparezca de la cola y aparezca en **Atención humana**. Escribe un mensaje manual o selecciona una foto del catálogo y pulsa **Enviar**. Comprueba la recepción en el contacto y el origen **Asesor desde Buildings**.
5. Finaliza la atención. Envía un mensaje desde el contacto y comprueba que aumente el indicador de mensajes sin leer bajo **Finalizada**. Reinicia el backend o reconecta WhatsApp y comprueba que conserve el estado. Pulsa **Reactivar chatbot**, verifica que la acción quede auditada y escribe un mensaje nuevo desde el contacto para confirmar que el asistente volvió a responder.
6. Con dos sesiones de administración, toma la misma conversación en paralelo. Solo la primera asignación debe habilitar el envío. Con dos contactos distintos, deriva uno a atención humana y verifica que el otro pueda continuar consultando el catálogo.

## Prueba con un teléfono vinculado real

1. Genera una solicitud de asesor desde el contacto autorizado y deja el caso en espera.
2. Desde la aplicación de WhatsApp de la cuenta vinculada a Buildings, responde directamente al contacto. Comprueba en Buildings que aparece el mensaje y que el caso pasa a **Atención humana** sin asignarse a un administrador específico.
3. Escribe «menú» desde el contacto autorizado. Verifica que el bot siga suspendido. Reactiva el bot desde Buildings, vuelve a escribir desde el contacto y confirma que un mensaje propio del bot aparezca como **Asistente virtual** sin suspender la conversación.
4. Con la conversación en **Automática**, envía otra respuesta desde la cuenta vinculada. Verifica que pase a **Atención humana**. Repite enviando un texto idéntico desde Buildings y desde la cuenta vinculada. El historial debe contener los dos mensajes con su clasificación correspondiente.
5. Si la librería no permite confirmar el origen, el mensaje aparecerá como **Origen sin identificar** y el asistente se suspenderá por precaución. La clasificación identifica envíos ajenos a Buildings. El tipo de dispositivo reportado por whatsapp-web.js es heurístico.

## Pruebas automatizadas

```powershell
npm.cmd --prefix backend run test:whatsapp
$env:WHATSAPP_INTEGRATION_TEST = 'true'
npm.cmd --prefix backend run test:whatsapp
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build -- --configLoader native
```

La integración requiere PostgreSQL migrado, un administrador activo y el asistente activo. Crea contactos aislados y elimina sus datos al terminar. El transporte de las pruebas simula WhatsApp. La comprobación con un dispositivo vinculado y la recepción de adjuntos reales se realizan con el procedimiento anterior.

## Archivos

| ?rea | Creados | Modificados |
| --- | --- | --- |
| Migraciones y configuraci?n | `backend/migrations/004_whatsapp_atencion.sql`, `backend/migrations/005_whatsapp_adjuntos.sql`, `backend/WHATSAPP.md` | `backend/.env.example`, `backend/scripts/migrate-whatsapp.js` |
| Backend | `backend/src/routes/whatsappInbox.js`, servicios `attention.js`, `contactAccess.js`, `conversationFlow.js`, `intent.js`, `messageHistory.js` y `realtime.js` en `backend/src/services/whatsapp/` | `backend/src/index.js`, rutas `whatsapp.js` y `whatsappAssistant.js`, servicios `assistant.js`, `commercialPhotos.js`, `connection.js`, `transport.js` y `verificationMessages.js` |
| Frontend | `frontend/src/WhatsAppInbox.jsx`, `frontend/src/WhatsAppInbox.css`, `frontend/src/useWhatsAppChanges.js` | `frontend/vite.config.js`, `frontend/src/AppLayout.jsx`, `AppLayout.css`, `CommercialGallery.jsx`, `WhatsAppAssistant.jsx` y `whatsappListing.js` |
| Pruebas y dependencias | `backend/tests/whatsapp-inbox.test.js` | `backend/tests/whatsapp-assistant.test.js`, `backend/tests/whatsapp-phase1.test.js`, manifiestos y archivos de bloqueo de npm en backend y frontend |

Dependencias agregadas: `socket.io` en backend y `socket.io-client` en frontend. El cat?logo actual admite fotograf?as JPG y PNG. Los adjuntos externos entrantes se identifican en el historial sin copiar sus archivos al servidor.
