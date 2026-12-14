
# Agenda de visitas de Buildings

El asistente envía un enlace individual al elegir **Solicitar una visita**. El enlace abre el calendario público sin iniciar sesión. La solicitud y su primer aviso de WhatsApp se registran juntos en PostgreSQL cuando el cliente confirma. Las solicitudes pendientes y las visitas confirmadas o reprogramadas consumen capacidad de la agenda general.

## Arranque

Desde la raíz del proyecto, en PowerShell:

```powershell
npm.cmd --prefix backend run migrate:whatsapp
npm.cmd --prefix backend run dev
```

En otra terminal:

```powershell
npm.cmd --prefix frontend run dev -- --host 0.0.0.0
```

Usa `--host 0.0.0.0` únicamente para una prueba autorizada en la red local. Efectúa la prueba con el teléfono conectado a la misma red. Usa la IP local de la computadora y el puerto de Vite como URL pública, por ejemplo `PUBLIC_APP_URL=http://192.168.1.50:5173`, sustituyendo la IP por la de tu equipo. Verifica primero que el teléfono pueda abrir esa dirección. Si usas un túnel HTTPS autorizado o un dominio, configura la URL HTTPS del frontend. El proxy del sitio debe servir la SPA en `/visita/*`, dirigir `/api` a Express y admitir las conexiones HTTP y WebSocket de Socket.IO. PostgreSQL queda en la red privada.

- `PUBLIC_APP_URL` es requerida para generar enlaces. Reinicia el backend después de cambiarla.
- `PUBLIC_WHATSAPP_NUMBER` es opcional. Contiene el número de **Buildings**, con prefijo internacional y sin el signo más. Si no se configura, se usa la cuenta vinculada cuando está disponible.
- Los avisos de agenda se entregan al chat individual vinculado con la visita. El calendario y la agenda reutilizan las dependencias ya instaladas.

Las migraciones `007_whatsapp_agenda.sql` y `008_whatsapp_agenda_origen.sql` conservan las visitas existentes. Los horarios semanales empiezan vacíos, la capacidad inicial es una visita y las notificaciones durante la atención humana están desactivadas inicialmente. Los recordatorios requieren consentimiento del cliente. Las visitas manuales usan la misma disponibilidad y solo generan mensajes cuando el contacto tiene una conversación vinculada.

## Prueba desde el teléfono

1. En **Atención a clientes → Configuración de agenda**, activa al menos un día futuro, agrega uno o más intervalos reales y guarda. Configura la duración, separación, capacidad, vigencias y anticipación.
2. En **Administrar** verifica que el inmueble esté desocupado y publicado. Usa una foto comercial autorizada si quieres que aparezca en la página.
3. Con WhatsApp vinculado y el asistente activo, escribe **menú** desde un chat individual. Elige categoría, inmueble y **Solicitar una visita**.
4. Abre el enlace en el teléfono. Selecciona día y hora, llena el nombre y confirma. Recarga y verifica que durante la vigencia del enlace se muestre el mismo folio.
5. En **Agenda de visitas**, comprueba que aparece la solicitud. Confírmala y, si es una prueba, verifica que al reprogramarla o cancelarla se libere el espacio anterior.
6. Desconecta WhatsApp y registra otra solicitud desde un enlace válido. Verifica que aparezca en Buildings y que el aviso se procese al reconectar. Comprueba por separado que el bot permanezca suspendido en atención humana.
7. Prueba un recordatorio de una visita confirmada con el consentimiento marcado y comprueba la entrega dentro del periodo configurado.

La cola se revisa cada 30 segundos. Si WhatsApp no devuelve confirmación después de intentar enviar un mensaje, se registra como incierto para evitar duplicarlo. El historial de la conversación muestra los avisos con el origen **Agenda de visitas**.

## Verificación automatizada

```powershell
$env:WHATSAPP_AGENDA_INTEGRATION = 'true'
$env:WHATSAPP_INTEGRATION_TEST = 'true'
npm.cmd --prefix backend run test:whatsapp
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build -- --configLoader native
```

La prueba de agenda crea una base temporal con datos aislados y la retira al terminar. Requiere permiso para crear bases PostgreSQL. Cubre enlace y caducidad, horarios bloqueados, privacidad, concurrencia en el último cupo, folio idempotente, confirmación, reprogramación, liberación de cupo, expiración y la cola de avisos con un transporte simulado. En Chrome se comprobó el flujo público con tamaño de pantalla móvil y la navegación administrativa con una API de prueba. La entrega real por WhatsApp, la reconexión en un entorno desplegado y la apertura desde un teléfono físico quedan para la prueba manual.

## Archivos

| Área | Creados | Modificados |
| --- | --- | --- |
| PostgreSQL | `backend/migrations/007_whatsapp_agenda.sql`, `backend/migrations/008_whatsapp_agenda_origen.sql` | `backend/scripts/migrate-whatsapp.js` |
| Backend | `backend/src/routes/agendaAdmin.js`, `agendaPublic.js`, servicios `agenda.js`, `agendaSlots.js` y `agendaWorker.js` en `backend/src/services/whatsapp/` | `backend/src/index.js`, rutas `index.js`, `whatsapp.js`, `whatsappAssistant.js`, servicios `assistant.js`, `conversationFlow.js`, `connection.js`, `messageHistory.js`, `backend/.env.example` |
| Frontend | `PublicVisit.jsx`, `VisitCalendar.jsx`, `VisitAgenda.jsx`, `VisitAgendaSettings.jsx`, `VisitAgenda.css`, `visitDates.js` en `frontend/src/` | `frontend/src/main.jsx`, `AppLayout.jsx`, `WhatsAppAssistant.jsx`, `WhatsAppInbox.jsx` |
| Pruebas y uso | `backend/tests/whatsapp-agenda.test.js`, `backend/AGENDA.md` | `backend/tests/whatsapp-assistant.test.js`, `backend/WHATSAPP.md` |
