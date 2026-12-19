// Public privacy policy for the store listing. One static page, Arabic then English, no scripts,
// no external assets, no tracking. Served by GET /privacy from the API itself.
const UPDATED_AR = '18 ديسمبر 2026';
const UPDATED_EN = '18 December 2026';

// Whoever hosts this ledger sets the contact address; nothing is baked in here. With no address
// the page simply asks the reader to go through their own system administrator.
const escapeHtml = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function privacyContact(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text || text.length > 120 || /[\u0000-\u001f\u007f]/.test(text)) return null;
  return text;
}

const style = `
:root{--base:#F5F7F5;--panel:#FFFFFF;--line:#D5E3D9;--text:#10241A;--muted:#54695C;--mint:#0B6B3A;--header:#07522C;--onGreen:#CDEBD9;--tint:#E4F2E9}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--base);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans Arabic","Noto Naskh Arabic",sans-serif;font-size:16px;line-height:1.7}
header{background:var(--header);color:#FFFFFF;padding:26px 20px 24px}
.wrap{max-width:760px;margin:0 auto;padding:0 20px}
header .wrap{padding:0}
.tag{color:var(--onGreen);font-size:14px;font-weight:700;margin:0 0 4px}
h1{font-size:28px;line-height:1.25;font-weight:800;margin:0}
header p.sub{margin:8px 0 0;color:var(--onGreen);font-size:15px}
main{padding:26px 0 8px}
article{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:20px 22px;margin:0 0 20px}
article h2{font-size:21px;font-weight:800;margin:0 0 4px;color:var(--text)}
article .lead{color:var(--muted);font-size:14px;margin:0 0 16px}
h3{font-size:16px;font-weight:800;margin:20px 0 6px;color:var(--mint)}
h3:first-of-type{margin-top:8px}
p,li{font-size:15px;margin:0 0 10px}
ul{margin:0 0 12px;padding-inline-start:22px}
li{margin:0 0 6px}
.note{background:var(--tint);border:1px solid var(--line);border-radius:12px;padding:12px 14px;font-size:14px;margin:14px 0 4px}
a{color:var(--mint)}
code{background:var(--base);border:1px solid var(--line);border-radius:6px;padding:1px 5px;font-size:14px;direction:ltr;display:inline-block}
footer{border-top:1px solid var(--line);margin-top:10px;padding:18px 0 40px;color:var(--muted);font-size:13px}
footer p{margin:0 0 6px}
[dir="ltr"]{text-align:left}
[dir="rtl"]{text-align:right}
@media (max-width:520px){article{padding:16px}header{padding:20px 16px}h1{font-size:24px}}
`;

const arabic = contact => `
<article lang="ar" dir="rtl">
  <h2>سياسة الخصوصية</h2>
  <p class="lead">تطبيق «حركة أموال الشركة» (Cash Ledger) — <code>com.omar.cashledger.mobile</code></p>

  <h3>ما هذا التطبيق</h3>
  <p>التطبيق واجهة لدفتر خزنة الشركة: يسجّل الأرصدة والحركات والإيصالات، ويستخدمه فريق الشركة بأدوار مختلفة (مالك، عضو، مُشاهد). التطبيق لا يملك سيرفراً خاصاً به ولا يرسل بياناتك إلى المطوّر.</p>

  <h3>أين تُخزَّن البيانات</h3>
  <p>التطبيق يتصل بسيرفر الشركة الذي يكتبه المستخدم عند أول تشغيل، وكل ما يُسجَّل — الحسابات، الأرصدة الافتتاحية، الحركات، أسماء المستخدمين، صور الإيصالات — يُخزَّن في قاعدة بيانات على ذلك السيرفر فقط، وهو سيرفر تديره الشركة نفسها.</p>
  <p>لا تُرسل بيانات الدفتر إلى المطوّر، ولا إلى أي خدمة خارجية، ولا إلى أي طرف ثالث. لا يوجد في التطبيق أي تحليلات أو تتبّع أو إعلانات أو تقارير أعطال.</p>

  <h3>ما يُخزَّن على الجهاز</h3>
  <ul>
    <li>عنوان سيرفر الشركة الذي كتبته ووافق عليه التطبيق.</li>
    <li>رمز الجلسة (session token) الذي يسلّمه السيرفر بعد تسجيل الدخول، ويُحفظ في مخزن آمن على الجهاز؛ ويمكن حمايته ببصمة الإصبع أو الوجه إن اخترت ذلك.</li>
    <li>تفضيلات العرض فقط: اللغة والمظهر (فاتح أو غامق).</li>
  </ul>
  <p>كلمة السر لا تُحفظ على الجهاز. لا يقرأ التطبيق جهات الاتصال ولا الموقع ولا أي ملفات، ولا يصل إلى الصور إلا عندما تختار أنت صورة إيصال لإرفاقها بحركة.</p>

  <h3>الأذونات</h3>
  <p>الكاميرا والصور تُطلب فقط لإضافة صورة إيصال، والبصمة تُطلب فقط إن فعّلت الفتح السريع. بيانات البصمة تبقى داخل نظام الهاتف ولا تُرسل إلى السيرفر ولا إلى أي مكان آخر.</p>

  <h3>مدة الاحتفاظ والنسخ الاحتياطي</h3>
  <p>تبقى البيانات على سيرفر الشركة إلى أن يحذفها مالك النظام. يأخذ السيرفر نسخة احتياطية يومية على نفس السيرفر، ويحتفظ بها 14 يوماً افتراضياً. حذف الحساب لا يحذف الحركات المسجَّلة باسمه، لأن سجل الدفتر يبقى للأغراض المحاسبية.</p>

  <h3>كيف تطلب حذف بياناتك</h3>
  <p>اطلب من مسؤول النظام في شركتك حذف حسابك وبياناتك من السيرفر${contact?`، أو راسل الجهة المسؤولة عن هذا السجل على <a href="mailto:${escapeHtml(contact)}">${escapeHtml(contact)}</a> وسيوجّه الطلب إلى مسؤول السيرفر.`:'.'} حذف التطبيق من الهاتف يمسح عنوان السيرفر ورمز الجلسة من الجهاز فقط، ولا يمسح شيئاً على السيرفر.</p>

  <div class="note">هذه الصفحة لا تحتوي على أي تتبّع أو إعلانات أو نصوص برمجية، ولا تُسجَّل زيارتها.</div>
</article>`;

const english = contact => `
<article lang="en" dir="ltr">
  <h2>Privacy policy</h2>
  <p class="lead">Company Cash Ledger — <code>com.omar.cashledger.mobile</code></p>

  <h3>What this app is</h3>
  <p>The app is a front end for the company cash ledger: it records balances, entries and receipts, and is used by the company's team with different roles (owner, member, viewer). The app has no server of its own and does not send your data to the developer.</p>

  <h3>Where the data lives</h3>
  <p>The app connects to the company server whose address the user enters on first launch. Everything recorded — accounts, opening balances, entries, usernames, receipt images — is stored in a database on that server, which the company runs itself.</p>
  <p>Ledger data is not sent to the developer, to any outside service, or to any third party. The app contains no analytics, no tracking, no advertising and no crash reporting.</p>

  <h3>What is stored on the device</h3>
  <ul>
    <li>The company server address you entered and the app accepted.</li>
    <li>The session token the server issues after sign-in, kept in the device's secure storage and optionally protected by fingerprint or face unlock.</li>
    <li>Display preferences only: language and light or dark appearance.</li>
  </ul>
  <p>The password is never saved on the device. The app does not read contacts, location or files, and only reaches your photos when you choose a receipt image to attach to an entry.</p>

  <h3>Permissions</h3>
  <p>Camera and photos are requested only to add a receipt image; biometrics only if you turn on quick unlock. Biometric data stays inside the phone's operating system and is never sent to the server or anywhere else.</p>

  <h3>Retention and backups</h3>
  <p>Data stays on the company server until the system owner deletes it. The server takes a daily backup on the same server and keeps it 14 days by default. Deleting an account does not delete the entries recorded under it, because the ledger record is kept for accounting purposes.</p>

  <h3>How to have your data removed</h3>
  <p>Ask your company's system administrator to delete your account and its data from the server${contact?`, or write to whoever runs this ledger at <a href="mailto:${escapeHtml(contact)}">${escapeHtml(contact)}</a> and they will pass the request to the server administrator.`:'.'} Removing the app from the phone clears only the server address and session token on the device; it deletes nothing on the server.</p>

  <div class="note">This page carries no tracking, advertising or scripts, and visits to it are not logged.</div>
</article>`;

export function privacyHtml(raw) {
const contact = privacyContact(raw);
return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="index, follow">
<meta name="description" content="سياسة الخصوصية لتطبيق حركة أموال الشركة — Privacy policy for Company Cash Ledger.">
<title>سياسة الخصوصية · Privacy policy — حركة أموال الشركة</title>
<style>${style}</style>
</head>
<body>
<header><div class="wrap">
  <p class="tag">دفتر الخزنة · Cash ledger</p>
  <h1>حركة أموال الشركة</h1>
  <p class="sub">سياسة الخصوصية · Privacy policy</p>
</div></header>
<main><div class="wrap">
${arabic(contact)}
${english(contact)}
</div></main>
<footer><div class="wrap">
  <p>آخر تحديث: ${UPDATED_AR} · Last updated: ${UPDATED_EN}</p>
  ${contact?`<p>للتواصل · Contact: <a href="mailto:${escapeHtml(contact)}">${escapeHtml(contact)}</a></p>`:''}
</div></footer>
</body>
</html>
`;
}
