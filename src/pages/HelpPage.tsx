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
} from 'lucide-react'

function FireTruckIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 17V7.5a1 1 0 0 0-1-1H4a1.5 1.5 0 0 0-1.5 1.5V16a1 1 0 0 0 1 1h1.2" />
      <path d="M15 17H9.2" />
      <path d="M19 17h1.7a1.3 1.3 0 0 0 1.3-1.3v-3.3a1 1 0 0 0-.22-.62l-3.1-3.9a1 1 0 0 0-.78-.38H14" />
      <circle cx="7" cy="18" r="2" />
      <circle cx="17" cy="18" r="2" />
      <path d="M4 3.8h7" />
      <path d="M5 3.8V6.5M10 3.8V6.5" />
      <path d="M15.4 8V6.8h1.8V8" />
    </svg>
  )
}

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
    <article className="help-page print-area mx-auto max-w-6xl space-y-5" aria-labelledby="help-title">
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
          <li className="flex gap-2"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-emerald-700 dark:text-[#6ee7b7]" aria-hidden="true" /> Сотрудник видит технику своего подразделения, может вводить выезды (включая «Смену на сегодня») и пересчитывать месячный учёт.</li>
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
            Вверху задаётся отчётный месяц: в шапке формы его можно листать стрелками или выбрать в календаре.
            Каждый доступный автомобиль — отдельная вкладка с госномером, маркой и числом выездов за месяц,
            поэтому переключаться между машинами можно одним нажатием.
          </Step>
          <Step n={2} title="Проверьте месячные показатели">
            В шапке карточки всегда видны: остаток топлива на 1-е число отчётного месяца, заправлено за
            месяц, остаток на 1-е число следующего месяца и показания спидометра (в начале и в конце
            месяца). Каждое значение можно уточнить карандашом — тогда оно сохранится как контрольная точка.
            Ссылка «Зафиксировать как начало …» сохраняет конечные значения как начало следующего месяца.
          </Step>
          <Step n={3} title="Укажите характер выезда">
            Нажмите подходящий шаблон: <b>🔄 Смена караула</b>, <b>⛽ Заправка</b>, <b>🔥 Пожар</b>,
            <b>📋 ПТУ</b>, <b>🎓 Занятия</b>, <b>🧯 ПТЗ</b> или <b>📌 Прочее</b>. Выбранная кнопка
            подсвечивается, а её название и место работы записываются в карточку как характер выезда.
            Шаблон «Смена караула» сразу подставляет норматив смены из карточки машины.
          </Step>
          <Step n={4} title="Внесите время работы и пробег">
            Укажите «Пройдено, км» и минуты работы: с насосом, без насоса и при смене караула — поля
            подписаны иконками. Кнопка <b>«Смена на сегодня»</b> в шапке формы открывает список доступных вам машин
            с галочками: отметьте нужные и нажмите «Создать». Машины, которым смена уже проставлена, месяц закрыт,
            нет нормы смены или не хватает остатка топлива, показаны в списке с причиной и недоступны для выбора.
            Кнопка доступна всем активным пользователям, включая водителей.
          </Step>
          <Step n={5} title="Проверьте спидометр и топливо">
            Показания спидометра рассчитываются автоматически: начальные плюс пройденные километры.
            Начальный остаток и спидометр подставляются из предыдущего выезда или месячного учёта.
            Если замеряли остаток в баке вручную, раскройте <b>«Дополнительно (сезон, ручной замер)»</b>,
            включите «Ручной замер остатка» и введите фактическое значение. Там же можно выбрать сезон:
            «Авто», «Зима» или «Лето».
          </Step>
          <Step n={6} title="Сохраните выезд">
            Под кнопкой сохранения видна строка расхода: приложение автоматически считает израсходованное
            топливо и остаток после сохранения, а также показывает применённый приказ и сезон, если они
            есть. Нажмите <b>«Сохранить выезд»</b> (при правке строки — «Сохранить правку»). Рядом есть
            переключатель <b>«Точность: 0.00 / 0.000 л»</b> — он меняет, с каким количеством знаков
            показывать литры на экране; выбор запоминается. Если появились предупреждения (большой пробег,
            много минут, отрицательный остаток, нет приказа), проверьте данные до сохранения.
          </Step>
          <Step n={7} title="Поправьте прошлые выезды в таблице">
            Под формой идёт таблица «Выезды за месяц»: на телефоне — карточками, на компьютере — таблицей
            с итогами внизу. Нажмите на строку или карточку — форма переключится в режим правки. Сотрудник
            может редактировать и удалять свои выезды; руководитель — выезды своего подразделения;
            администратор — любые.
          </Step>
        </ol>
        <Shot
          src="/help/02-trip-top.png"
          alt="Вкладки автомобилей и месячные показатели карточки: остаток на 1 число, заправка за месяц, спидометр"
          caption="Шаги 1–2: вкладки автомобилей и месячные показатели карточки."
        />
        <Shot
          src="/help/03-trip-work.png"
          alt="Форма выезда: дата, характер выезда, место работы, пройденные километры и минуты работы"
          caption="Шаги 3–4: характер выезда, пробег и время работы."
        />
        <Shot
          src="/help/04-trip-fuel.png"
          alt="Поля спидометра, заправки и блок дополнительных настроек с ручным замером остатка"
          caption="Шаг 5: спидометр, заправка и ручной замер остатка в разделе «Дополнительно»."
        />
      </section>

      <section id="calc" className="card scroll-mt-24" aria-labelledby="calc-title">
        <h2 id="calc-title" className="mb-1 text-xl font-extrabold">3. Проверка расчёта</h2>
        <p className="text-sm leading-relaxed text-gray-600 dark:text-[#c9bbb5]">
          Расход и остаток пересчитываются автоматически при вводе километров и минут. Строка расхода под
          кнопкой сохранения показывает, сколько топлива израсходовано и какой остаток получится после
          сохранения. Под настройками выводятся предупреждения, если данные выглядят подозрительно.
        </p>
        <Note>
          <b>Как считается расход.</b> Топливо считается по официальному «Расчёту норм расхода ГСМ
          на 2026 год»: городская часть пробега — по городскому циклу, загородная — по загородному,
          отдельно для зимнего и летнего периода; минуты работы — по нормам насоса, работы без насоса
          и смены караула из эксплуатационных карточек. Расход выезда считается без округления
          (например, 12 км × 0,3059 = 3,6708 л). Остаток в баке округляется до сотых в каждой строке,
          как в эксплуатационной карточке: к предыдущему остатку прибавляется заправка и вычитается
          расход, округлённые до сотых. Поэтому строка на экране всегда сходится: 107,96 − 4,98 =
          102,98 л. Ручной замер остатка сохраняется как введён. При точности 0,000 расход
          показывается с тремя знаками, а остаток по-прежнему хранится до сотых. Итог месяца по
          расходу считается по точным значениям.
        </Note>
        <Shot
          src="/help/05-trip-calc.png"
          alt="Строка предпросмотра расчёта: израсходовано, остаток, переключатель точности и предупреждения"
          caption="Если остаток отрицательный или появились предупреждения — проверьте пробег, минуты и заправку."
        />
        <Note tone="warn">
          <b>Остаток не должен быть отрицательным.</b> Чаще всего причина — слишком большой пробег,
          забытая заправка или неверные минуты работы. Исправьте данные до сохранения.
        </Note>
        <Note>
          Начало месяца — это контрольная точка. Если поменять остаток или спидометр на 1 число,
          приложение пересчитает все последующие выезды этой машины, включая цепочку спидометра.
        </Note>
      </section>

      <section id="journal" className="card scroll-mt-24" aria-labelledby="journal-title">
        <h2 id="journal-title" className="mb-1 text-xl font-extrabold">4. Журнал и исправления</h2>
        <p className="text-sm leading-relaxed text-gray-600 dark:text-[#c9bbb5]">
          В журнале хранятся все выезды. Фильтруйте их по машине, датам или характеру работы; фильтр по
          подразделению доступен администратору и начальнику УПО. На телефоне записи показываются
          карточками, на компьютере — таблицей с описанием и спидометром.
        </p>
        <Shot
          src="/help/06-journal.png"
          alt="Журнал выездов: фильтры по машине, датам и характеру, таблица с расходом и остатком"
          caption="Журнал: фильтры, поиск и кнопки редактирования. Изменения пересчитывают остатки по цепочке."
        />
        <ul className="mt-3 space-y-2 text-sm text-gray-700 dark:text-[#ded2cc]">
          <li className="flex gap-2"><CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-700 dark:text-[#6ee7b7]" aria-hidden="true" /> Сотрудник может редактировать и удалять только свои выезды; руководитель — выезды своего подразделения; администратор — любые.</li>
          <li className="flex gap-2"><CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-700 dark:text-[#6ee7b7]" aria-hidden="true" /> В окне правки блок «Прогноз после сохранения» показывает предыдущий остаток, заправку, расчётный расход и итоговый остаток. Если остаток отрицательный или превышает ёмкость бака, приложение предупредит перед сохранением.</li>
          <li className="flex gap-2"><CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-700 dark:text-[#6ee7b7]" aria-hidden="true" /> После изменения или удаления выезда расход, остаток и цепочка спидометра следующих выездов пересчитываются автоматически.</li>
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
            по последнему выезду. Машины можно отфильтровать по номеру, а администратор — ещё и
            по подразделению.
          </Step>
          <Step n={2} title="Проверьте начальные значения">
            Если для месяца ещё нет записи, значения подставляются из последнего выезда предыдущего месяца.
            Их можно исправить: ручное изменение помечается словом «вручную» и сохраняется как контрольная точка.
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
          Добавлять и редактировать технику могут администратор, начальник части и начальник УПО;
          удалять технику может только администратор.
        </p>
        <Shot
          src="/help/08-vehicles.png"
          alt="Справочник техники: список машин, топливо, норматив смены и статус"
          caption="Проверьте, что у машины заполнены ёмкость бака и норматив смены — от них зависят подсказки и расчёт."
        />
        <ul className="mt-3 space-y-2 text-sm text-gray-700 dark:text-[#ded2cc]">
          <li className="flex gap-2"><CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-700 dark:text-[#6ee7b7]" aria-hidden="true" /> В карточке машины администратор может проверить и при необходимости изменить нормы расхода 2026 года (город/загород, зима/лето, насос, без насоса, смена). После сохранения выезды с начала месяца пересчитываются.</li>
          <li className="flex gap-2"><AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-700 dark:text-[#f6c96f]" aria-hidden="true" /> Кнопка «Пересчитать все выезды» доступна только администратору и запускает пересчёт по актуальным нормам для всей техники.</li>
        </ul>
        <Note>
          Если машина больше не используется, переведите её в статус «Списана», а не удаляйте:
          история выездов сохранится.
        </Note>
      </section>

      <section id="stats" className="card scroll-mt-24" aria-labelledby="stats-title">
        <h2 id="stats-title" className="mb-1 text-xl font-extrabold">7. Сводка и экспорт</h2>
        <p className="text-sm leading-relaxed text-gray-600 dark:text-[#c9bbb5]">
          Раздел «Сводка» называется «Расход и заправка топлива». Вверху выбирается подразделение
          (если доступно несколько), ниже — компактные карточки показателей, график, оперативная
          информация и подробная таблица по подразделениям или машинам.
        </p>
        <Shot
          src="/help/09-stats.png"
          alt="Страница сводки: компактные карточки расхода, заправки, остатка и парка, график и таблица"
          caption="Сводка: компактные карточки 2×2 на телефоне и 4 в ряд на компьютере, график, оперативная информация и таблица."
        />
        <ul className="mt-3 space-y-2 text-sm text-gray-700 dark:text-[#ded2cc]">
          <li className="flex gap-2"><BarChart3 size={17} className="mt-0.5 shrink-0 text-primary-700 dark:text-[#ffa294]" aria-hidden="true" /> В карточках «Расход», «Заправлено» и «Остаток в баках» дизель и бензин показаны раздельно, без общего итога. Ниже видны доли топлива, покрытие расхода и заполнение баков.</li>
          <li className="flex gap-2"><Calculator size={17} className="mt-0.5 shrink-0 text-primary-700 dark:text-[#ffa294]" aria-hidden="true" /> В карточке «Остаток в баках» показан объём баков. Если ёмкость указана не у всей техники, выводятся «Известный объём» и «Заполнено известных баков», а процент заполнения помечается знаком «≈».</li>
          <li className="flex gap-2"><BarChart3 size={17} className="mt-0.5 shrink-0 text-primary-700 dark:text-[#ffa294]" aria-hidden="true" /> График «Динамика расхода и заправок» переключается по топливу («Оба», «Дизель», «Бензин») и периоду: «Сутки», «7 дней», «Месяц», «3 мес.», «6 мес.», «Год».</li>
          <li className="flex gap-2"><AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-700 dark:text-[#f6c96f]" aria-hidden="true" /> «Оперативная информация» показывает расход и остатки по подразделениям или машинам, заполнение баков и предупреждает о низком остатке (меньше 15%).</li>
          <li className="flex gap-2"><Calculator size={17} className="mt-0.5 shrink-0 text-primary-700 dark:text-[#ffa294]" aria-hidden="true" /> В таблице «Подразделения» или «Машины» столбцы ДТ и бензина разделены, есть поиск и сортировка по заголовкам. На телефоне таблица превращается в карточки.</li>
          <li className="flex gap-2"><CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-700 dark:text-[#6ee7b7]" aria-hidden="true" /> Excel-отчёт содержит лист «Сводка» по всем выбранным подразделениям с итогами и отдельный подробный лист по каждому подразделению: машины, марка, топливо, статус, раздельные расход/заправка/остаток по ДТ и бензину, бак, заполнение и число выездов.</li>
          <li className="flex gap-2"><CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-700 dark:text-[#6ee7b7]" aria-hidden="true" /> Кнопки экспорта: «Скачать Excel» для текущей выборки; если открыто одно подразделение и доступно несколько — «Это подразделение» и «Все подразделения». В таблице по подразделениям есть отдельная кнопка скачивания у каждой строки.</li>
        </ul>
        <Note>
          В Excel-файле на листе «Сводка» и на листах подразделений есть примечание, если ёмкость баков
          указана не у всей техники: процент заполнения в этом случае считается только по машинам
          с известной ёмкостью.
        </Note>
      </section>

      <section id="mobile" className="card scroll-mt-24" aria-labelledby="mobile-title">
        <h2 id="mobile-title" className="mb-1 text-xl font-extrabold">8. Телефон и тёмная тема</h2>
        <p className="text-sm leading-relaxed text-gray-600 dark:text-[#c9bbb5]">
          На телефоне внизу экрана появляется меню: «Выезд», «Журнал», «Техника», «Месячный учёт»,
          а при наличии доступа — «Сводка». Подписи выровнены по центру и не обрезаются. Активный раздел
          подсвечивается. На компьютере те же разделы доступны в верхней шапке.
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
            <p className="text-sm text-gray-600 dark:text-[#c9bbb5]">Мягкий тёмный фон и светлый текст. Удобна вечером и в тёмных помещениях.</p>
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
            <summary className="cursor-pointer font-bold">Откуда берутся начальные спидометр и остаток топлива?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Приложение подставляет их автоматически из предыдущего выезда или из «Месячного учёта». Показания спидометра в форме только для чтения: конечные значения считаются как начальные плюс пройденные километры. Изменить начало можно в «Месячном учёте» или исправлением предыдущего выезда в журнале.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Как ввести фактический остаток в баке после замера?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">В форме выезда раскройте «Дополнительно (сезон, ручной замер)», включите «Ручной замер остатка» и укажите фактический остаток в литрах. Приложение предупредит, что следующие выезды будут считаться от этого значения.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Почему расход получился 0?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Скорее всего, на дату выезда нет действующего приказа с нормами для этой машины. В предупреждениях под формой появится «Нет приказа/нормы — расход может быть 0». Обратитесь к администратору.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Почему остаток ушёл в минус?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Проверьте пробег, минуты работы и заправку. Если данные верны, возможно, неверно начало месяца — исправьте его в «Месячном учёте» и сохраните пересчёт.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Почему не сохраняется выезд?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Проверьте обязательные поля: дата, характер выезда, спидометр и корректность введённых данных. Остаток не может быть отрицательным или превышать ёмкость бака. Если период закрыт, сохранение запрещено — обратитесь к руководителю.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Что будет, если исправить прошлый выезд?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Расход, остаток и спидометр всех последующих выездов этой машины пересчитаются автоматически. Месячный учёт также обновится, если начальные значения не были зафиксированы вручную.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Кому доступна кнопка «Смена на сегодня»?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Всем активным пользователям, включая водителей. Она открывает окно со списком доступных вам машин и галочками: по умолчанию отмечены все, кому смену можно создать, лишние можно снять. У машин, которым смена уже проставлена, месяц закрыт, нет нормы смены или не хватает остатка топлива, галочка заблокирована и указана причина. Внизу окна видно, сколько записей будет создано; после создания показывается сводка «Создано / пропущено» с причинами.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Почему в «Сводке» у процента заполнения стоит «≈»?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Значит, ёмкость баков указана не у всей техники. Процент заполнения считается только по машинам с известной ёмкостью; в Excel-отчёте об этом есть отдельное примечание.</p>
          </details>
          <details className="rounded-xl border border-gray-200 px-4 py-3 dark:border-[#3d342f]">
            <summary className="cursor-pointer font-bold">Зачем переключатель «Точность: 0.00 / 0.000 л»?</summary>
            <p className="mt-2 text-sm text-gray-700 dark:text-[#ded2cc]">Он меняет, сколько знаков после запятой показывать в расходе и остатках на экране: сотые, как в бумажной эксплуатационной карточке, или тысячные для более точного контроля. Выбор запоминается на устройстве и не влияет на хранимые данные.</p>
          </details>
        </div>
      </section>

      <footer className="card text-center text-sm text-gray-600 dark:text-[#c9bbb5]">
        <div className="mb-2 flex items-center justify-center gap-2 font-bold text-gray-800 dark:text-[#f1e9e5]">
          <FireTruckIcon size={18} /> Учёт расхода топлива пожарной техники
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
