# Sports Challenge v0.6.1 — краткая инструкция

## 1. Новые фичи и исправления багов

Рабочая цепочка:

`локальный проект → проверка → GitHub main → Vercel автоматически → sports.vanaku.com`

1. Вносить изменения в локальный проект.
2. Проверять их локально.
3. Commit + push в GitHub `main`.
4. Vercel автоматически создаёт Production deployment.
5. Убедиться в Vercel, что deployment имеет статус `Ready` / `Production`.
6. Проверить `https://sports.vanaku.com`.

При обычных изменениях кода не нужно повторно настраивать GoDaddy, DNS или Firebase Authorized Domains.

## 2. Test Tools ON/OFF — теперь через приложение

Начиная с v0.6.1 для обычного переключения Test Tools не нужно менять `NEXT_PUBLIC_TEST_TOOLS` в Vercel.

1. Войти пользователем Admin.
2. Включить `Admin mode ON`.
3. Открыть `Admin`.
4. Нажать `Test Tools ON/OFF`.

Настройка сохраняется в Firestore: `settings/app.testToolsEnabled`.
Изменение применяется без GitHub commit и без Vercel redeploy.

Старая переменная `NEXT_PUBLIC_TEST_TOOLS` используется только как совместимый fallback до первого сохранения переключателя через Admin UI.

## 3. Регистрация

В форме регистрации теперь есть два поля:

- Password
- Confirm password

Если пароли не совпадают, аккаунт не создаётся.

## 4. Forgot password

1. На Login ввести email зарегистрированного пользователя.
2. Нажать `Forgot password?`.
3. Firebase Authentication отправит письмо со ссылкой для сброса пароля.

Для production-домена `sports.vanaku.com` запись должна оставаться в Firebase Authentication → Settings → Authorized domains.

## 5. Что включено в этот архив

- версия `v0.6.1`;
- Admin UI для Test Tools;
- Confirm password;
- Forgot password;
- production TypeScript fixes, которые были внесены после исходного архива v0.6;
- release notes и подробная инструкция в папке `docs`.
