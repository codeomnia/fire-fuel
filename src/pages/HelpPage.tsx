import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  BookOpen,
  Calculator,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  HelpCircle,
  Moon,
  MousePointerClick,
  Printer,
  ShieldCheck,
  Sun,
  Truck,
} from 'lucide-react'

type ShotProps = {
  src: string
  alt: string
  caption: string
}

function Shot({ src, alt, caption }: ShotProps) {
  return (
    <figure className="my-4 overflow-hidden rounded-xl border border-gray-200 bg-gray-50 dark:border-[#3d342f] dark:bg-[#241f1c]">
      <a href={src} target="_blank" rel="noreferrer" title="Открыть изображение в полном размере">
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="block w-full h-auto"
        />
      </a>
      <figcaption className="border-t border-gray-200 px-3 py-2 text-xs text-gray-600 dark:border-[#3d342f] dark:text-[#c9bbb5]">
        {caption}
      </figcaption>
    </figure>
  )
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary-700 text-sm font-extrabold text-white">
        {n}
      </span>
      <div className="min-w-0">
        <div className="font-bold text-gray-900 dark:text-[#faf6f4]">{title}</div>
        <div className="mt-1 text-sm leading-relaxed text-gray-700 dark:text-[#ded2cc]">{children}</div>
      </div>
    </li>
  )
}

function Note({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'ok' }) {
  const styles =
    tone === 'warn'
      ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-[#6b5420] dark:bg-[#3a2a12] dark:text-[#ffdb92]'
      : tone === 'ok'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-[#1f5a45] dark:bg-[#123328] dark:text-[#a7f3d0]'
        : 'border-primary-200 bg-primary-50 text-primary-900 dark:border-[#6b2c29] dark:bg-[#351615] dark:text-[#ffd4cc]'
  const Icon = tone === 'warn' ? AlertTriangle : tone === 'ok' ? CheckCircle2 : HelpCircle
  return (
    <div className={`my-4 flex gap-3 rounded-xl border px-4 py-3 text-sm leading-relaxed ${styles}`} role="note">
      <Icon size={19} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}

export default function HelpPage() {
  // Перед печатью подгружаем все скриншоты, чтобы они попали в PDF.
  const printGuide = () => {
    document.querySelectorAll<HTMLImageElement>('.help-page img').forEach((img) => {
      img.loading = 'eager'
    })
    window.setTimeout(() => window.print(), 300)
  }

  return (
    <article className="help-page print-area mx-auto max-w-4xl space-y-5" aria-labelledby="help-title">
      <header className="card">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-primary-50 px-3 py-1 text-xs font-bold text-primary-800 dark:bg-[#351615] dark:text-[#ffb8ad]">
              <BookOpen size={14} aria-hidden="true" /> Инструкция
            </div>
            <h1 id="help-title" className="page-title">Как работать с приложением</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-600 dark:text-[#c9bbb5]">
              Короткая наглядная инструкция для водителей и руководителей: от входа до месячного учёта.
              Все шаги можно открыть на телефоне, планшете или компьютере.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2 no-print">
            <button type="button" className="btn-secondary !min-h-[44px] !px-3 !py-2" onClick={printGuide}>
              <Printer size={17} /> Печать / PDF
            </button>
            <Link to="/trip" className="btn-primary !min-h-[44px] !px-3 !py-2">
              <ArrowLeft size={17} /> К выезду
            </Link>
          </div>
        </div>
      </header>

      <nav className="card no-print" aria-label="Содержание инструкции">
        <div className="mb-2 flex items-center gap-2 text-sm font-bold text-gray-800 dark:text-[#f1e9e5]">
          <MousePointerClick size={17} aria-hidden="true" /> Содержание
        </div>
        <ol className="grid gap-1.5 text-sm sm:grid-cols-2">
          {[
            ['#login', 'Вход и выбор темы'],
            ['#trip', 'Карточка и новый выезд'],
            ['#calc', 'Проверка расчёта'],
            ['#journal', 'Журнал и исправления'],
            ['#monthly', 'Месячный учёт'],
            ['#vehicles', 'Справочник техники'],
            ['#stats', 'Сводка и экспорт'],
            ['#mobile', 'Телефон и тёмная тема'],
            ['#faq', 'Частые вопросы'],
          ].map(([href, label]) => (
            <li key={href}>
              <a className="rounded px-1 py-0.5 font-semibold text-primary-700 underline decoration-primary-300 underline-offset-2 hover:text-primary-800 dark:text-[#ffa294] dark:decoration-[#7f3a35]" href={href}>
                {label}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <section id="login" className="card scroll-mt-24" aria-labelledby="login-title">
        <h2 id="login-title" className="mb-1 text-xl font-extrabold">1. Вход и выбор темы</h2>
        <p className="text-sm leading-relaxed text-gray-600 dark:text-[#c9bbb5]">
          Откройте адрес приложения, введите служебный email и пароль. Роль и подразделение подставляются
          автоматически. Если пароль не подходит — обратитесь к администратору, самостоятельно менять роль нельзя.
        </p>
        <Shot
          src="/help/01-login.jpg"
          alt="Экран входа: поля Email и Пароль, кнопки Вход и Регистрация"
          caption="Экран входа. Для сотрудника достаточно ввести email и пароль."
        />
        <ul className="mt-3 space-y-2 text-sm text-gray-700 dark:text-[#ded2cc]">
          <li className="flex gap-2"><Sun size={17} className="mt-0.5 shrink-0 text-amber-600 dark:text-[#f6c96f]" aria-hidden="true" /> Кнопка с солнцем и луной в шапке переключает светлую и тёмную тему. Выбор запоминается на этом устройстве.</li>
          <li className="flex gap-2"><HelpCircle size={17} className="mt-0.5 shrink-0 text-primary-700 dark:text-[#ffa294]" aria-hidden="true" /> Кнопка «?» всегда открывает эту инструкцию.</li>
          <li className="flex gap-2"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-emerald-700 dark:text-[#6ee7b7]" aria-hidden="true" /> Сотрудник видит технику своего подразделения и может вводить выезды и пересчитывать месячный учёт.</li>
        </ul>
      </section>

      <section id="trip" className="card scroll-mt-24" aria-labelledby="trip-title">
        <h2 id="trip-title" className="mb-1 text-xl font-extrabold">2. Карточка и новый выезд</h2>
        <p className="text-sm leading-relaxed text-gray-600 dark:text-[#c9bbb5]">
          Раздел «Выезд» — рабочий экран в виде эксплуатационных карточек. Сверху выбирается отчётный
          месяц, ниже — вкладка с номером автомобиля. Внутри вкладки: месячные показатели, форма нового
          выезда и таблица выездов месяца.
        </p>
        <ol className="mt-4 space-y-4">
          <Step n={1} title="Выберите месяц и автомобиль">
            Вверху задаётся отчётный месяц. Каждый доступный автомобиль — отдельная вкладка с госномером
            и числом выездов за месяц, поэтому переключаться между машинами можно одним нажатием.
          </Step>
          <Step n={2} title="Проверьте месячные показатели">
            В шапке карточки всегда видны: остаток топлива на 1-е число отчётного месяца, заправлено за
            месяц, остаток на 1-е число следующего месяца и показания спидометра (в начале и в конце
            месяца). Каждое значение можно уточнить карандашом — тогда оно сохранится как контрольная точка.
          </Step>
          <Step n={3} title="Укажите характер выезда">
            Нажмите подходящий шаблон: <b>🔄 Смена караула</b>, <b>⛽ Заправка</b>, <b>🔥 Пожар</b>,
            <b> 📋 ПТУ</b>, <b>🎓 Занятия</b>, <b>🧯 ПТЗ</b> или <b>📌 Прочее</b>. Выбранная кнопка
            подсвечивается, а её название и место работы записываются в карточку как характер выезда.
            Шаблон «Смена караула» сразу подставляет норматив смены из карточки машины.
          </Step>
          <Step n={4} title="Внесите время работы и пробег">
            Укажите километры по городу (или общий пробег), минуты с насосом, без насоса и при смене
            караула — поля подписаны иконками. Кнопка <b>«Смена на сегодня»</b> в шапке формы создаёт
            запись «Смена караула» на сегодня сразу для всех ваших машин: уже проставленные смены
            и легковые без нормы смены пропускаются.
          </Step>
          <Step n={5} title="Проверьте спидометр и топливо">
            Начальные показания подставляются автоматически. Если замеряли остаток в баке вручную,
            поставьте галочку «Скорректировать остаток…» и введите фактическое значение.
          </Step>
          <Step n={6} title="Сохраните выезд">
            Проверьте блок «Расчёт по нормам» и нажмите <b>«Сохранить выезд»</b> (при правке строки —
            «Сохранить правку»). Рядом с расчётом есть переключатель <b>«Точность: 0.00 / 0.000 л»</b> —
            он меняет, с каким количеством знаков показывать литры на экране; выбор запоминается.
            Если появились предупреждения, приложение попросит подтвердить сохранение.
          </Step>
          <Step n={7} title="Поправьте прошлые выезды в таблице">
            Под формой идёт таблица выездов месяца в формате эксплуатационной карточки. Нажмите на строку —
            форма переключится в режим правки. Удалить выезд может администратор.
          </Step>
        </ol>
        <Shot
          src="/help/02-trip-top.png"
          alt="Вкладки автомобилей и месячные показатели карточки: остаток на 1 число, заправка за месяц, спидометр"
          caption="Шаги 1–2: вкладка с номером машины и месячные показатели карточки."
        />
        <Shot
          src="/help/03-trip-work.png"
          alt="Блок работы автомобиля: минуты с насосом, без насоса, смена караула, километры"
          caption="Шаги 3–4: время работы, пробег и подсказка о смене караула."
        />
        <Shot
          src="/help/04-trip-fuel.png"
          alt="Блок спидометра и топлива: показания на начало и конец, остаток на начало, заправка, выбор сезона"
          caption="Шаг 5: начальные показания, заправка и сезон норм."
        />
      </section>

      <section id="calc" className="card scroll-mt-24" aria-labelledby="calc-title">
        <h2 id="calc-title" className="mb-1 text-xl font-extrabold">3. Проверка расчёта</h2>
        <p className="text-sm leading-relaxed text-gray-600 dark:text-[#c9bbb5]">
          Блок «Расчёт по нормам» пересчитывается автоматически. В нём видно, какой приказ и сезон применены,
          сколько топлива израсходовано и какой остаток получится после сохранения.
        </p>
        <Note>
          <b>Как считается расход.</b> Топливо считается по официальному «Расчёту норм расхода ГСМ
          на 2026 год»: городская часть пробега — по городскому циклу, загородная — по загородному,
          отдельно для зимнего и летнего периода; минуты работы — по нормам насоса, работы без насоса
          и смены караула из эксплуатационных карточек. Расход считается без промежуточного округления
          (например, 12 км × 0,3059 = 3,6708 л), а остаток в баке округляется до сотых в каждой строке —
          как в эксплуатационной карточке. Поэтому итог месяца и последний остаток могут отличаться от
          «начало − израсходовано» на 0,01 л: так устроена карточка, это не ошибка расчёта.
        </Note>
        <Shot
          src="/help/05-trip-calc.png"
          alt="Блок расчёта по нормам: остаток на 1 число, израсходовано, заправлено, остаток в баке"
          caption="Если остаток отрицательный или появились предупреждения — проверьте пробег, минуты и заправку."
        />
        <Note tone="warn">
          <b>Остаток не должен быть отрицательным.</b> Чаще всего причина — слишком большой пробег,
          забытая заправка или неверные минуты работы. Исправьте данные до сохранения.
        </Note>
        <Note>
          Начало месяца — это контрольная точка. Если поменять остаток или спидометр на 1 число,
          приложение пересчитает все последующие выезды этой машины.
        </Note>
      </section>

      <section id="journal" className="card scroll-mt-24" aria-labelledby="journal-title">
        <h2 id="journal-title" className="mb-1 text-xl font-extrabold">4. Журнал и исправления</h2>
        <p className="text-sm leading-relaxed text-gray-600 dark:text-[#c9bbb5]">
          В журнале хранятся все выезды. Фильтруйте их по машине, подразделению (для администратора
          и начальника УПО), датам или характеру работы. На телефоне записи показываются карточками,
          на компьютере — таблицей.
        </p>
        <Shot
          src="/help/06-journal.png"
          alt="Журнал выездов: фильтры по машине и датам, таблица с расходом и остатком"
          caption="Журнал: фильтры, поиск и кнопки редактирования. Изменения пересчитывают остатки по цепочке."
        />
        <ul className="mt-3 space-y-2 text-sm text-gray-700 dark:text-[#ded2cc]">
          <li className="flex gap-2"><CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-700 dark:text-[#6ee7b7]" aria-hidden="true" /> Сотрудник может редактировать и удалять только свои выезды; руководитель — выезды своего подразделения.</li>
          <li className="flex gap-2"><CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-700 dark:text-[#6ee7b7]" aria-hidden="true" /> После изменения или удаления выезда расход и остаток следующих выездов пересчитываются автоматически.</li>
          <li className="flex gap-2"><AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-700 dark:text-[#f6c96f]" aria-hidden="true" /> Если период закрыт, редактирование недоступно — обратитесь к руководителю.</li>
        </ul>
      </section>

      <section id="monthly" className="card scroll-mt-24" aria-labelledby="monthly-title">
        <h2 id="monthly-title" className="mb-1 text-xl font-extrabold">5. Месячный учёт</h2>
        <p className="text-sm leading-relaxed text-gray-600 dark:text-[#c9bbb5]">
          «Месячный учёт» — отдельная страница с начальными показателями на 1 число. Это контрольная
          точка для всех выездов месяца.
        </p>
        <Shot
          src="/help/07-monthly.png"
          alt="Страница месячного учёта: выбор месяца, остаток топлива и спидометр на 1 число"
          caption="Выберите месяц, проверьте остаток и спидометр на 1 число, при необходимости добавьте примечание."
        />
        <ol className="mt-4 space-y-4">
          <Step n={1} title="Выберите отчётный месяц">
            Нажмите на поле месяца и выберите нужный период. Список машин покажет остатки на конец месяца
            по последнему выезду.
          </Step>
          <Step n={2} title="Проверьте начальные значения">
            Если запись уже есть, значения можно исправить. Ручное изменение помечается словом «вручную»
            и сохраняется как контрольная точка.
          </Step>
          <Step n={3} title="Нажмите «Сохранить и пересчитать»">
            Приложение сохранит начало месяца и пересчитает последующие выезды. Это может занять несколько секунд.
          </Step>
        </ol>
        <Note tone="ok">
         Сотрудник тоже может пересчитать месячный учёт. Если кнопка сохранения недоступна — проверьте,
          что выбрана машина вашего подразделения и месяц не закрыт.
        </Note>
        <Note>
          Ссылка «Открыть Месячный учёт» на странице выезда открывает эту страницу в новой вкладке
          сразу на нужной машине и месяце.
        </Note>
      </section>

      <section id="vehicles" className="card scroll-mt-24" aria-labelledby="vehicles-title">
        <h2 id="vehicles-title" className="mb-1 text-xl font-extrabold">6. Справочник техники</h2>
        <p className="text-sm leading-relaxed text-gray-600 dark:text-[#c9bbb5]">
          Здесь хранятся карточки машин: марка, тип, госномер, топливо, ёмкость бака и норматив смены караула.
          Добавлять и редактировать технику могут администратор и начальник части.
        </p>
        <Shot
          src="/help/08-vehicles.png"
          alt="Справочник техники: список машин, топливо, норматив смены и статус"
          caption="Проверьте, что у машины заполнены ёмкость бака и норматив смены — от них зависят подсказки и расчёт."
        />
        <Note>
          Если машина больше не используется, переведите её в статус «Списана», а не удаляйте:
          история выездов сохранится.
        </Note>
      </section>

      <section id="stats" className="card scroll-mt-24" aria-labelledby="stats-title">
        <h2 id="stats-title" className="mb-1 text-xl font-extrabold">7. Сводка и экспорт</h2>
        <p className="text-sm leading-relaxed text-gray-600 dark:text-[#c9bbb5]">
          «Сводка» показывает расход и заправки по дням, машинам и подразделениям. Переключайте период —
          от суток до года, включая 3 и 6 месяцев, — и вид топлива, чтобы сравнить показатели.
        </p>
        <Shot
          src="/help/09-stats.png"
          alt="Страница сводки: карточки расхода, график и таблица по машинам"
          caption="Сводка: периоды, дизель/бензин, график и таблица. Excel-отчёт можно скачать по всем подразделениям или по каждому отдельно."
        />
        <ul className="mt-3 space-y-2 text-sm text-gray-700 dark:text-[#ded2cc]">
          <li className="flex gap-2"><BarChart3 size={17} className="mt-0.5 shrink-0 text-primary-700 dark:text-[#ffa294]" aria-hidden="true" /> Кнопки «Сутки», «7 дней», «Месяц», «3 мес.», «6 мес.» и «Год» меняют период графика и таблицы.</li>
          <li className="flex gap-2"><Calculator size={17} className="mt-0.5 shrink-0 text-primary-700 dark:text-[#ffa294]" aria-hidden="true" /> Итоги по машинам помогают найти перерасход или забытую заправку.</li>
          <li className="flex gap-2"><CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-700 dark:text-[#6ee7b7]" aria-hidden="true" /> Кнопка «Скачать Excel» формирует подробный отчёт: сводку и отдельный лист по каждому подразделению.</li>
        </ul>
      </section>

      <section id="mobile" className="card scroll-mt-24" aria-labelledby="mobile-title">
        <h2 id="mobile-title" className="mb-1 text-xl font-extrabold">8. Телефон и тёмная тема</h2>
        <p className="text-sm leading-relaxed text-gray-600 dark:text-[#c9bbb5]">
          На телефоне внизу экрана появляется меню: «Выезд», «Журнал», «Техника», «Месячный учёт», «Сводка».
          Подписи выровнены по центру и не обрезаются. Активный раздел подсвечивается.
        </p>
        <Shot
          src="/help/10-mobile-nav.png"
          alt="Нижнее меню на телефоне: Выезд, Журнал, Техника, Месячный учёт, Сводка"
          caption="Мобильное меню: полные подписи, ровные иконки и подсветка активного раздела."
        />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-gray-200 p-4 dark:border-[#3d342f]">
            <div className="mb-1 flex items-center gap-2 font-bold"><Sun size={18} className="text-amber-600 dark:text-[#f6c96f]" aria-hidden="true" /> Светлая тема</div>
            <p className="text-sm text-gray-600 dark:text-[#c9bbb5]">Тёмный текст на светлом фоне. Подходит для улицы и хорошо освещённых помещений.</p>
          </div>
          <div className="rounded-xl border border-gray-200 p-4 dark:border-[#3d342f]">
            <div className="mb-1 flex items-center gap-2 font-bold"><Moon size={18} className="text-primary-700 dark:text-[#ffa294]" aria-hidden="true" /> Тёмная тема</div>
            <p className="text-sm text-gray-600 dark:text-[#c9bbb5]">Мягкий тёмный фон и светлый текст. Удобна вечером и в темных помещениях.</p>
          </div>
        </div>
        <Shot
          src="/help/11-dark-theme.png"
          alt="Страница выезда в тёмной теме: тёмные карточки, светлый текст, красные акценты"
          caption="Тёмная тема: карточки, поля ввода и подписи остаются читаемыми."
        />
        <Note>
          <b>Совет для телефона.</b> Добавьте приложение на главный экран через меню браузера
          «Добавить на главный экран» — так оно будет открываться как обычное приложение.
        </Note>
      </section>

      <section id="faq" className="card scroll-mt-24" aria-labelledby="faq-title">
        <h2 id="faq-title" className="mb-3 text-xl font-extrabold">9. Частые вопросы</h2>
        <div className="space-y-2">
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Почему поля «спидометр в начале» и «остаток на 1 число» заблокированы?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Приложение уже знает начало из месячного учёта или предыдущего выезда. Так остатки не расходятся. Изменить начало можно в «Месячном учёте» или исправлением предыдущего выезда в журнале.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Почему расход получился 0?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Скорее всего, на дату выезда нет действующего приказа с нормами для этой машины. Проверьте блок «Расчёт по нормам»: там будет написано «нет действующего приказа». Обратитесь к администратору.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Почему остаток ушёл в минус?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Проверьте пробег, минуты работы и заправку. Если данные верны, возможно, неверно начало месяца — исправьте его в «Месячном учёте» и сохраните пересчёт.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Почему не сохраняется выезд?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Проверьте обязательные поля: машина, дата, характер выезда, спидометр на конец и остаток на начало. Если период закрыт, сохранение запрещено — обратитесь к руководителю.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Что будет, если исправить прошлый выезд?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Расход и остаток всех последующих выездов этой машины пересчитаются автоматически. Месячный учёт также обновится, если начальные значения не были зафиксированы вручную.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Кнопка «Смена на сегодня» — что делает?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Создаёт запись «Смена караула» на сегодняшнюю дату сразу для всех доступных вам машин с нормативом смены. Перед созданием приложение спросит подтверждение и покажет, сколько машин участвует и сколько легковых будет пропущено. Уже проставленные смены не дублируются.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Зачем переключатель «Точность: 0.00 / 0.000 л»?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Он меняет, сколько знаков после запятой показывать в расходе и остатках на экране: сотые, как в бумажной эксплуатационной карточке, или тысячные для более точного контроля. Выбор запоминается на устройстве и не влияет на хранимые данные.</p>
          </details>
        </div>
      </section>

      <footer className="card text-center text-sm text-gray-600 dark:text-[#c9bbb5]">
        <div className="mb-2 flex items-center justify-center gap-2 font-bold text-gray-800 dark:text-[#f1e9e5]">
          <Truck size={18} aria-hidden="true" /> Учёт работы пожарной техники
        </div>
        <p>Если что-то работает не так — опишите шаги и сделайте скриншот. Так проблему можно исправить быстрее.</p>
        <div className="mt-3 flex flex-wrap justify-center gap-2 no-print">
          <Link to="/trip" className="btn-secondary !min-h-[44px] !px-4 !py-2"><ClipboardList size={17} /> Новый выезд</Link>
          <Link to="/monthly" className="btn-secondary !min-h-[44px] !px-4 !py-2"><CalendarDays size={17} /> Месячный учёт</Link>
          <button type="button" className="btn-secondary !min-h-[44px] !px-4 !py-2" onClick={printGuide}><Printer size={17} /> Печать</button>
        </div>
      </footer>
    </article>
  )
}

