# English Tutor Hub ✦

Веб-приложение для преподавателя английского языка и его студентов: задания, тренажёр словаря (карточки Лейтнера), тесты, аналитика прогресса, достижения, рейтинг и панель учителя.

🌐 **Live Demo (Vercel):** https://english-tutor-hub-sigma.vercel.app

## Стек
- **Frontend:** Vanilla HTML/CSS/ES6+ SPA (без внешних зависимостей)
- **Backend:** Node.js HTTP & REST API (`server.js` / `api/index.js`)
- **База данных:** Turso (libSQL) с локальным fallback на `node:sqlite`
- **Авторизация:** Регистрация и вход по логину и паролю (`scrypt` + Bearer-сессии)

## Демо-аккаунты (пароль: `123456`)
- `ivan` — студент (Иван)
- `maria` — студент (Мария)
- `alex` — студент (Алекс)
- `teacher` — преподаватель (Учитель)

## Локальный запуск
1. Скопируйте `.env.example` в `.env` и при необходимости укажите `TURSO_DATABASE_URL` и `TURSO_AUTH_TOKEN`.
2. Запустите сервер:
   ```bash
   npm start
   ```
3. Откройте `http://localhost:3000`.
