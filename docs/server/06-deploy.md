# 06 — النشر على خادم واحد

> ينفّذ القسم 6 من [05-delivery-plan.md](05-delivery-plan.md) والأقسام 8–10 من [03-auth-security.md](03-auth-security.md). الملفات في [`deploy/`](../../deploy).
>
> **لمن:** من يدير الخادم، ويعرف SSH وأوامر Linux الأساسية. كل الأوامر على الخادم إلا ما كُتب عنده «على جهازك».
>
> **الحالة:** لم يُنفَّذ نشر فعلي بعد. ما جُرّب منها وما لم يُجرَّب في [تقرير B5-1](../reports/report-B5-1.md).

## 1. الصورة العامة

```
المتصفح ──443──▶ Caddy ── /  و /r/*   ملفات الواجهة: /opt/tabshora/current/dist
                       └─ /api/*      127.0.0.1:3000 (tabshora.service)
                                          ├── PostgreSQL 17 على 127.0.0.1:5432
                                          └── المرفقات: /var/lib/tabshora/files

pgBackRest ── نسخ القاعدة وWAL كل دقيقة، مشفّرة ──▶ مخزن S3 لدى مزوّد آخر
restic ────── المرفقات والأسرار كل ليلة، مشفّرة ──▶ مخزن S3 (حاوية أخرى)
```

| المكان | ما فيه | المالك والصلاحية |
| --- | --- | --- |
| `/opt/tabshora/releases/<commit>` | إصدار مبني كامل | `deploy`، يقرؤه الجميع |
| `/opt/tabshora/current` | رابط إلى الإصدار العامل | `deploy` |
| `/etc/tabshora/env` | إعدادات الخادم وأسراره | `root:tabshora 0640` |
| `/etc/tabshora/maintenance.env` | رابط قاعدة دور الصيانة وحده | `root:root 0600` |
| `/etc/tabshora/restic.env`، `alert.env` | مخزن restic، وعناوين التنبيه | `root:root 0600` |
| `/etc/tabshora/caddy.env` | النطاق | `root:root 0644` |
| `/etc/pgbackrest/pgbackrest.conf` | مخزن نسخ القاعدة ومفتاح تشفيرها | `postgres:postgres 0600` |
| `/var/lib/tabshora/files` | المرفقات (`FILES_DIR`) | `tabshora 0700` |

**مستخدمو النظام:** `deploy` لمن يدير (SSH وsudo)، و`tabshora` للخادم بلا صدفة، و`postgres` و`caddy` من حزمتيهما.

**خادم العرض** نسخة مستقلة بالخطوات نفسها على خادم آخر، بأسرار أخرى ونطاق آخر مثل `demo.`. الفرق كله في القسم 9.

## 2. الخادم النظيف

Ubuntu 24.04 LTS، و2 vCPU و4 GB و80 GB (05 §6). اطلب من المزوّد قرصاً مشفّراً إن أتاحه.

**قبل البدء:** سجل `A` (و`AAAA` إن كان للخادم IPv6) للنطاق يشير إلى الخادم بمدة 5 دقائق.

ادخل أول مرة بمستخدم `root`، وأنشئ مستخدم الإدارة بمفتاحك:

```bash
adduser --disabled-password --gecos "" deploy
usermod -aG sudo deploy
passwd deploy    # كلمة sudo، وليست للدخول
install -d -o deploy -g deploy -m 0700 /home/deploy/.ssh
install -o deploy -g deploy -m 0600 /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
```

**من نافذة أخرى تأكد أن `ssh deploy@الخادم` و`sudo true` يعملان**، ثم أغلق الدخول بكلمة المرور وبـ`root`:

```bash
sudo tee /etc/ssh/sshd_config.d/10-tabshora.conf >/dev/null <<'E'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
E
sudo sshd -t && sudo systemctl reload ssh
```

الجدار الناري والتحديثات:

```bash
sudo timedatectl set-timezone Asia/Riyadh    # منطقة المدرسة: مواعيد النسخ في ليلها
sudo apt update && sudo apt -y full-upgrade
sudo apt -y install ufw fail2ban unattended-upgrades curl gnupg jq restic
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp     # HTTP/3
sudo ufw enable
sudo dpkg-reconfigure -plow unattended-upgrades
```

الحزم من مستودعاتها الرسمية: [PostgreSQL (PGDG)](https://wiki.postgresql.org/wiki/Apt)، و[Caddy](https://caddyserver.com/docs/install#debian-ubuntu-raspbian)، و[Node.js 22 (NodeSource)](https://github.com/nodesource/distributions). اتبع صفحة كل منها لإضافة المستودع، ثم:

```bash
sudo apt -y install postgresql-17 pgbackrest caddy nodejs
node --version                    # v22 (الإصدار الذي تعمل عليه اختبارات CI)
caddy version                     # 2.8 أو أحدث
systemctl is-active postgresql@17-main
```

مستخدم الخادم ومجلداته:

```bash
sudo adduser --system --group --no-create-home --shell /usr/sbin/nologin tabshora
sudo install -d -o deploy -g deploy -m 0755 /opt/tabshora /opt/tabshora/releases
sudo install -d -o root -g tabshora -m 0750 /etc/tabshora
sudo install -d -o tabshora -g tabshora -m 0750 /var/lib/tabshora
sudo install -d -o tabshora -g tabshora -m 0700 /var/lib/tabshora/files
```

## 3. نقل الإصدار إلى الخادم

لا يحتاج الخادم دخولاً إلى GitHub. **على جهازك** من جذر المستودع، بعد التأكد أن CI أخضر على الـcommit:

```powershell
$sha = git rev-parse --short=12 HEAD
git -c core.autocrlf=false archive --format=tar.gz -o "tabshora-$sha.tar.gz" HEAD
scp "tabshora-$sha.tar.gz" deploy@SERVER:/tmp/
```

`core.autocrlf=false` ضروري على Windows، وإلا وصلت ملفات Linux بنهايات أسطر Windows.

**على الخادم:**

```bash
sha=PUT_THE_COMMIT_HERE
rel=/opt/tabshora/releases/$sha
mkdir "$rel" && tar -xzf "/tmp/tabshora-$sha.tar.gz" -C "$rel" && cd "$rel"
chmod +x deploy/bin/* deploy/backup/*.sh
```

البناء في القسم 7. ما يلي يقرأ ملفاته من `$rel`، فابقَ في هذه الصدفة.

## 4. قاعدة البيانات والأدوار الثلاثة

فحص سلامة الصفحات (`checksums`) يُفعَّل والقاعدة فارغة، وبه يكتشف pgBackRest التلف أثناء النسخ:

```bash
sudo systemctl stop postgresql@17-main
sudo -u postgres /usr/lib/postgresql/17/bin/pg_checksums --enable -D /var/lib/postgresql/17/main
sudo install -o postgres -g postgres -m 0644 deploy/postgres/tabshora.conf /etc/postgresql/17/main/conf.d/
sudo systemctl start postgresql@17-main
```

`archive_command` يفشل ويُعاد حتى يُعدّ المخزن في القسم 10، ولا يضيع شيء.

```bash
sudo -u postgres psql -v ON_ERROR_STOP=1 < deploy/postgres/setup.sql
```

| الدور | لمن | ما يملكه |
| --- | --- | --- |
| `tabshora_owner` | الترحيلات فقط | الجداول. كلمته **لا تُحفظ على الخادم** |
| `tabshora_app` | الخادم | قراءة وكتابة الصفوف، بلا حذف من الجداول المالية |
| `tabshora_maintenance` | مهمة الليل | قراءة وحذف في ثلاثة جداول سجلات |

ولّد ثلاث كلمات (`openssl rand -hex 24` لكل واحدة) واحفظها في مدير الكلمات، ثم اضبطها. `\password` يجزّئها قبل إرسالها، فلا تظهر في سجل:

```bash
sudo -u postgres psql -c '\password tabshora_owner'
sudo -u postgres psql -c '\password tabshora_app'
sudo -u postgres psql -c '\password tabshora_maintenance'
```

استعمل حروفاً وأرقاماً و`-` و`_` فقط، لأن الكلمة تدخل في رابط.

## 5. الترحيلات

تحتاج حزم الخادم (`npm ci`)، فنفّذ أمري التثبيت والبناء من القسم 7 أولاً، ثم:

```bash
deploy/bin/migrate.sh           # يسأل عن كلمة tabshora_owner
deploy/bin/migrate.sh status    # Pending: 0
```

**الأدوار قبل الترحيلات:** الترحيل الأول ينشئ `tabshora_app` و`tabshora_maintenance` إن لم يجدهما، و`tabshora_owner` لا يملك إنشاء الأدوار.

## 6. الإعدادات والأسرار

```bash
sudo install -o root -g tabshora -m 0640 server/.env.example /etc/tabshora/env
sudoedit /etc/tabshora/env
```

كل متغير مشروح في [`server/.env.example`](../../server/.env.example). قيم الإنتاج:

| المتغير | القيمة |
| --- | --- |
| `NODE_ENV` | `production` |
| `APP_ORIGIN` | `https://النطاق` بلا شرطة أخيرة |
| `DATABASE_URL` | `postgres://tabshora_app:الكلمة@127.0.0.1:5432/tabshora` |
| `FILES_DIR` | `/var/lib/tabshora/files` |
| `ENABLED_MODULES` | فارغ (الإصدار الأول) أو ما اتُّفق عليه |
| `JWT_SECRET`، `FILE_URL_SECRET` | سر مولَّد لكل واحد |
| `RECEIPT_TOKEN_KEYS` | `v1:` ثم سر مولَّد. **لا يُغيَّر بعد أول إيصال** |

**احذف من النسخة** سطر `MAINTENANCE_DATABASE_URL`، فمكانه ملف وحده لا يصل إلى الخادم:

```bash
sudo install -o root -g root -m 0600 /dev/null /etc/tabshora/maintenance.env
sudoedit /etc/tabshora/maintenance.env
# MAINTENANCE_DATABASE_URL=postgres://tabshora_maintenance:PASSWORD@127.0.0.1:5432/tabshora
sudo install -o root -g root -m 0600 deploy/backup/alert.env.example /etc/tabshora/alert.env
sudoedit /etc/tabshora/alert.env
```

`alert.env`: من يصله خبر الفشل، المطوّر ومن يعيّنه المالك. الرسالة اسم الخدمة واسم الخادم فقط.

## 7. البناء

```bash
cd "$rel"
npm ci && VITE_DATA_SOURCE=http npm run build
npm ci --prefix server && npm run server:build
echo "COMMIT_SHA=$sha" > release.env
grep -rlE 'buildDemoSeed|tabshora\.dataset|النيلين' dist && echo "STOP: demo data in the build"
```

- `VITE_DATA_SOURCE=http` **إلزامي**: بدونه تُبنى الواجهة على البيانات التجريبية وتبدو سليمة. السطر الأخير يكشف ذلك، ويجب ألا يطبع شيئاً.
- لا تحذف حزم التطوير من `server/node_modules`: أوامر المدير والصيانة تعمل بـ`tsx`، والترحيلات بـ`dbmate`، وكلاهما منها.

## 8. التشغيل

الوحدات وإعداد Caddy:

```bash
ln -sfn "$rel" /opt/tabshora/current
sudo install -m 0644 deploy/systemd/tabshora*.service deploy/systemd/tabshora*.timer /etc/systemd/system/
sudo install -m 0755 deploy/bin/tabshora-admin /usr/local/bin/tabshora-admin
sudo install -D -m 0644 deploy/journald/tabshora.conf /etc/systemd/journald.conf.d/tabshora.conf
sudo systemctl restart systemd-journald

sudo install -m 0644 deploy/caddy/caddy.env.example /etc/tabshora/caddy.env
sudoedit /etc/tabshora/caddy.env          # النطاق
sudo install -D -m 0644 deploy/caddy/tabshora.conf /etc/systemd/system/caddy.service.d/tabshora.conf
sudo install -m 0644 deploy/caddy/Caddyfile /etc/caddy/Caddyfile
sudo systemctl daemon-reload
```

افحصها قبل تشغيلها:

```bash
systemd-analyze verify /etc/systemd/system/tabshora*
sudo bash -c 'set -a; . /etc/tabshora/caddy.env; caddy validate --config /etc/caddy/Caddyfile'
```

المدرسة والمالك، **في الإنتاج فقط** (خادم العرض: القسم 9 بدلاً منها):

```bash
sudo tabshora-admin create-school --name "اسم المدرسة" --currency SAR --timezone Asia/Riyadh --country-code 966
sudo tabshora-admin create-owner --email OWNER@EXAMPLE.COM --name "اسم المالك"
```

الأمر الثاني يطبع كلمة مؤقتة **مرة واحدة**. سلّمها للمالك يداً بيد، ويغيّرها عند أول دخول.

```bash
sudo systemctl enable --now tabshora tabshora-maintenance.timer
sudo systemctl restart caddy
```

مؤقتات النسخ تُفعَّل في القسم 10 بعد إعداد المخزن.

### التحقق

```bash
curl -s https://DOMAIN/api/health       # {"status":"ok"}
curl -s https://DOMAIN/api/version      # commit هو الإصدار الذي نشرته
curl -sI https://DOMAIN/ | grep -iE 'strict-transport|content-security|referrer'
sudo ss -ltnp | grep -E ':(3000|5432)'  # على 127.0.0.1 و[::1] فقط
sudo systemctl start tabshora-maintenance && journalctl -u tabshora-maintenance -n 3   # ثلاثة أعداد
```

**رمز الإيصال لا يدخل السجل.** اطلب رمزاً مميزاً من الصفحة ومن الـAPI، ثم والخادم متوقف (حينها يكتب Caddy خطأ فيه عنوان الطلب):

```bash
curl -so /dev/null "https://DOMAIN/r/1LEAKTESTaaaaaaaaaaaaaaa"
curl -so /dev/null "https://DOMAIN/api/v1/public/receipts/1LEAKTESTaaaaaaaaaaaaaaa"
sudo systemctl stop tabshora
curl -so /dev/null "https://DOMAIN/api/v1/public/receipts/1LEAKTESTaaaaaaaaaaaaaaa"
sudo systemctl start tabshora
sudo journalctl -u caddy -u tabshora --since -5min | grep -c LEAKTEST    # يجب أن يكون 0
sudo journalctl -u caddy --since -5min | grep '"status":502'             # وفيه receipts/* بلا رمز
```

**الحد لكل زائر لا للجميع.** من جهازك 25 مرة، ثم **من هاتف على شبكة الجوال** مرة:

```bash
for i in $(seq 25); do curl -so /dev/null -w '%{http_code} ' https://DOMAIN/api/v1/public/receipts/1aaaaaaaaaaaaaaaaaaaaaa; done
```

يجب أن ترى 404 عشرين مرة ثم 429، وأن يفتح الهاتف `https://DOMAIN/r/1aaaaaaaaaaaaaaaaaaaaaa` ويقول إن الإيصال غير موجود. إن مُنع الهاتف أيضاً فكل الزوار يظهرون بعنوان واحد. وتأكد أن الزائر لا يزوّر عنوانه (يبقى 429):

```bash
curl -so /dev/null -w '%{http_code}\n' -H 'X-Forwarded-For: 198.51.100.9' https://DOMAIN/api/v1/public/receipts/1aaaaaaaaaaaaaaaaaaaaaa
```

**لا تضع CDN** (مثل Cloudflare بالوضع الوسيط) أمام الخادم قبل ضبط `trusted_proxies` و`trusted_proxies_strict` في الـCaddyfile، وإلا اشترك كل الزوار في حد واحد. أعد هذين الفحصين بعدها.

## 9. بيانات العرض (خادم العرض فقط)

> **ممنوع في الإنتاج.** البيانات مختلقة، ولكل حسابات العرض كلمة مرور واحدة. لا يُنشأ `/etc/tabshora/DEMO` على خادم الإنتاج أبداً.

على خادم العرض، بدل أمري `create-school` و`create-owner`:

```bash
sudo touch /etc/tabshora/DEMO
sudo /opt/tabshora/current/deploy/bin/load-demo.sh
```

يحمّل مدرسة «النيلين الأهلية» ويطبع بريد الدخول وكلمته مرة واحدة. ثلاثة أشياء تمنع الخطأ: السكربت يرفض بلا ملف `DEMO`، و`load-seed` يرفض قاعدة فيها مدرسة أو مستخدمون، ويرفض `NODE_ENV=production` (والسكربت وحده يتجاوز هذه بعد التأكد من الملف).

**تجديدها** (التواريخ نسبية ليوم التحميل): أوقف `tabshora`، ثم احذف القاعدة **على خادم العرض** بـ`sudo -u postgres dropdb tabshora`، ونفّذ من `setup.sql` أمر `CREATE DATABASE` وما بعده، ثم `migrate.sh` ثم `load-demo.sh`.

## 10. النسخ الاحتياطي

| ماذا | كيف | متى | أقصى ما يضيع |
| --- | --- | --- | --- |
| القاعدة | pgBackRest: كامل وتفاضلي وWAL مستمر | الأحد 02:00، بقية الليالي 02:00، WAL كل دقيقة فيها تغيير | **دقائق (RPO ≤ 5)** |
| المرفقات والأسرار (`/etc/tabshora`، `/etc/pgbackrest`) | restic | كل ليلة 02:45 | يوم |

**المخزن:** لدى مزوّد آخر أو منطقة أخرى (القرار في analysis-model §22.1)، بحاويتين أو على الأقل مسارين، ومفتاح دخول لكل واحدة. فعّل في المخزن الاحتفاظ بالإصدارات (versioning) أو القفل (object lock) لمدة 30 يوماً، لأن من يخترق الخادم يملك مفتاحاً يحذف به النسخ.

### القاعدة

```bash
sudo install -d -o postgres -g postgres -m 0750 /etc/pgbackrest
sudo install -o postgres -g postgres -m 0600 deploy/backup/pgbackrest.conf.example /etc/pgbackrest/pgbackrest.conf
sudoedit /etc/pgbackrest/pgbackrest.conf
sudo -u postgres pgbackrest --stanza=tabshora stanza-create
sudo -u postgres pgbackrest --stanza=tabshora check
sudo systemctl start tabshora-db-backup@full
sudo -u postgres pgbackrest --stanza=tabshora info
```

### المرفقات والأسرار

```bash
sudo install -o root -g root -m 0600 deploy/backup/restic.env.example /etc/tabshora/restic.env
sudoedit /etc/tabshora/restic.env
sudo bash -c 'set -a; . /etc/tabshora/restic.env; restic init'
sudo systemctl start tabshora-files-backup
sudo bash -c 'set -a; . /etc/tabshora/restic.env; restic ls latest | grep -E "tabshora/env|pgbackrest.conf"'
```

### المؤقتات

```bash
sudo systemctl enable --now tabshora-db-backup-full.timer tabshora-db-backup-diff.timer \
  tabshora-db-check.timer tabshora-rpo-check.timer tabshora-files-backup.timer
systemctl list-timers 'tabshora*'
```

- **`tabshora-rpo-check`** كل 5 دقائق: يفشل إن انتظر ملف WAL أكثر من 5 دقائق أو امتلأ القرص 80%.
- **`tabshora-db-check`** كل صباح: يكتب WAL ويتأكد أنه وصل المخزن.
- أي فشل يرسل تنبيهاً، مرة في الساعة لكل خدمة. جرّبه: `sudo systemctl start tabshora-alert@test.service`.
- **الخادم المتوقف لا ينبّه عن نفسه.** أضف فحصاً خارجياً كل دقيقة على `https://DOMAIN/api/health` من خدمة مراقبة، ينبّه الشخصين نفسيهما.

### ما يُحفظ خارج الخادم

**في مدير كلمات المالك، ونسخة مطبوعة عنده:**

1. محتوى `/etc/tabshora/restic.env` كاملاً. **هذا يفتح كل ما عداه**: داخل نسخة restic مفتاح تشفير نسخ القاعدة و`RECEIPT_TOKEN_KEYS`. بضياعه تضيع النسخ كلها.
2. `RECEIPT_TOKEN_KEYS` و`repo1-cipher-pass` أيضاً، احتياطاً لتلف نسخة restic.
3. كلمة `tabshora_owner`، وهي غير موجودة في أي مكان آخر.
4. دخول المزوّد والنطاق ومخزن النسخ، باسم المالك.

## 11. اختبار الاستعادة الشهري

**أول أحد من كل شهر.** يثبت أن المدرسة تعود من المخزن ومما في مدير الكلمات وحدهما. اختبار فاشل حادث يُعالج قبل أي عمل آخر.

**1) على الإنتاج:** اختر لحظة هادئة من الليلة الماضية (قبل نسخة الثانية ليلاً، فيُختبر WAL أيضاً) وخذ أرقامها. الملف أعداد ومجاميع وأرقام إيصالات، بلا أسماء:

```bash
until='2027-01-03 01:00:00+03'
sudo -u postgres psql -XAtq -d tabshora -v ON_ERROR_STOP=1 -v until="$until" \
  < /opt/tabshora/current/deploy/backup/restore-counts.sql > expected.txt
```

**2) خادم مؤقت جديد:** القسمان 2 و3، والبناء من القسم 7 **بالإصدار العامل نفسه**، ورابط `current`. لا تنفّذ 4 ولا 5 ولا 6 ولا 10. ثم احذف القاعدة الفارغة التي أنشأتها الحزمة، **على الخادم المؤقت وحده**:

```bash
sudo pg_dropcluster --stop 17 main
```

**3)** انقل إليه `expected.txt`، واكتب `restic.env` **من مدير كلمات المالك لا من خادم الإنتاج**، ثم:

```bash
sudo /opt/tabshora/current/deploy/backup/restore-test.sh "2027-01-03 01:00:00+03" expected.txt restic.env
```

| الخطوة | ما تثبته |
| --- | --- |
| 1 | كلمة restic المحفوظة تفتح النسخة، وفيها الأسرار |
| 2 | القاعدة تعود إلى اللحظة المطلوبة من نسخة سابقة وWAL |
| 3 | الأعداد والمبالغ وآخر رقم إيصال لكل فرع وعام مطابقة للإنتاج |
| 4 | الترقيم بلا ثغرات، وحماية السجلات المالية قائمة، والصفحات والفهارس سليمة |
| 5 | كل مرفق موجود وبصمته صحيحة |
| 6 | الخادم يقلع بـ`RECEIPT_TOKEN_KEYS` المستعاد، فالإيصالات القديمة تُطبع وتُتحقق |

السكربت يرفض العمل إن وجد `/etc/tabshora/env` أو قاعدة، كي لا يُشغَّل على الإنتاج خطأً، ولا يكتب في المخزن. يحل محل `schema-check` المذكور في 05 §6، لأن `schema-check.sql` يختبر بالكتابة على قاعدة فارغة ولا يعمل على بيانات حقيقية.

**4) سجّل النتيجة** في الجدول، وأرسل للمالك سطراً بها، **واحذف الخادم المؤقت** لأن عليه بيانات المدرسة وأسرارها.

| التاريخ | اللحظة المستعادة | النتيجة | المدة | من نفّذه |
| --- | --- | --- | --- | --- |
| | | | | |

### حين يضيع الخادم فعلاً

الهدف 4 ساعات. خادم جديد بخطوات الاختبار نفسها، والفروق:

1. **أوقف القديم أولاً** إن كان ما زال يعمل: خادمان يكتبان في مخزن واحد يفسدان النسخ.
2. أعد `/etc/tabshora` و`/etc/pgbackrest` والمرفقات من restic بصلاحيات القسم 1، ومعها `restic.env` من مدير الكلمات. **لا تولّد `RECEIPT_TOKEN_KEYS` جديداً.**
3. أعد القاعدة إلى آخر لحظة، بلا `--type` ولا `--archive-mode`: `sudo -u postgres pgbackrest --stanza=tabshora --delta restore`، وثبّت `deploy/postgres/tabshora.conf` قبل تشغيلها.
4. القسم 8 بلا `create-school` ولا `create-owner`، ثم حوّل DNS، ثم فعّل مؤقتات القسم 10 وخذ نسخة كاملة فوراً.
5. أخبر المدرسة باللحظة التي عادت إليها البيانات، لتراجع الإيصالات الورقية بعدها.

## 12. إصدار جديد

القسمان 3 و7 على الإصدار الجديد والقديم ما زال يعمل، ثم:

```bash
cd "$rel"
readlink /opt/tabshora/current           # احفظه، فإليه التراجع
deploy/bin/migrate.sh status
deploy/bin/migrate.sh
ln -sfn "$rel" /opt/tabshora/current
sudo systemctl restart tabshora
curl -s https://DOMAIN/api/version
```

- انشر خارج دوام المدرسة: الانقطاع ثوانٍ، ومن كان يكتب في نموذج قد يحتاج تحديث الصفحة.
- إن تغيّر شيء في `deploy/systemd` أو `deploy/caddy` أو `deploy/postgres` فأعد تثبيته كما في 4 و8. السكربتات داخل الإصدار تتبدل معه، عدا `tabshora-admin`.
- أبقِ آخر ثلاثة إصدارات واحذف الأقدم من `/opt/tabshora/releases`.

## 13. التراجع

**الكود وحده، وهو المعتاد:**

```bash
ln -sfn /opt/tabshora/releases/OLD_COMMIT /opt/tabshora/current
sudo systemctl restart tabshora
curl -s https://DOMAIN/api/version
```

يعمل لأن الترحيلات **توسّع ثم تضيّق على نشرين** (05 §6): الإصدار السابق يعمل على المخطط الجديد. راجع ذلك في كل ترحيل قبل نشره.

**لا تشغّل `dbmate rollback` على الإنتاج:** نصف التراجع في الترحيلات يحذف جداول وأعمدة بما فيها. ترحيل خاطئ يُصلَح بترحيل جديد.

**البيانات نفسها فسدت:** استعادة إلى لحظة قبل الفساد (القسم 11) على خادم آخر أولاً، ثم يقرر المالك: كل ما سُجّل بعد تلك اللحظة يضيع، ومنه إيصالات بيد أولياء الأمور.

## 14. قبل أول مدرسة حقيقية

لا بيانات حقيقية قبل اكتمال القائمة. من نفّذ البند يكتب التاريخ بجانبه.

**النظام نفسه**
- [ ] الصندوق والإقفال والمصروفات (B3-2) والتقارير والمستخدمون (B4) تعمل على الخادم. **اليوم لا تعمل**: شاشاتها تفتح وتقول إنها غير متاحة، ولا يستطيع المالك إضافة موظف.
- [ ] CI أخضر على الـcommit المنشور، و`npm audit --omit=dev` في الجذر و`server/` بلا نتائج حرجة.
- [ ] المراجعة الأمنية واختبار الحمل (B5-3).

**النطاق وHTTPS**
- [ ] النطاق وحساب المزوّد باسم المالك، وتجديدهما تلقائي، وDNS بمدة 5 دقائق.
- [ ] `https://` يفتح بلا تحذير، و`http://` يحوّل إليه، وتقييم SSL Labs ‏A أو أعلى.
- [ ] `APP_ORIGIN` هو النطاق نفسه (الدخول وأي حفظ يعملان).

**الوصول من أماكن المستخدمين**
- [ ] **من الرياض:** من شبكة المدرسة ومن جوال، الدخول وتسجيل دفعة. اكتب زمن فتح الصفحة الأولى وزمن حفظ الدفعة.
- [ ] **من مصر:** من شبكة منزلية ومن جوال، الدخول وصفحة تحقق `/r/…` من رمز QR مطبوع. اكتب الزمن نفسه، وجرّب شركتي اتصال على الأقل.
- [ ] **من السودان** إن كان أولياء أمور هناك: صفحة التحقق وحدها.
- [ ] القياس نفسه لكل بلد:
  `curl -so /dev/null -w 'dns %{time_namelookup} tls %{time_appconnect} total %{time_total}\n' https://DOMAIN/`

**الحماية**
- [ ] فحصا القسم 8: الحد لكل زائر من شبكتين، والعنوان المزوَّر لا يفلت.
- [ ] رمز الإيصال لا يظهر في السجل (القسم 8).
- [ ] من خارج الخادم: `nmap -Pn DOMAIN` لا يرى إلا 22 و80 و443.
- [ ] SSH بالمفتاح فقط، ومن يملك مفتاحاً مكتوب ومعروف للمالك.
- [ ] لا `/etc/tabshora/DEMO`، ولا حساب عرض، وصلاحيات ملفات الأسرار كما في القسم 1.
- [ ] زمن الدخول أقل من 300 مللي ثانية على هذا الخادم (03 §3).

**النسخ الاحتياطي**
- [ ] `pgbackrest info` يعرض نسخة كاملة، و`systemctl list-timers 'tabshora*'` يعرض ستة مؤقتات.
- [ ] تنبيه تجريبي وصل الشخصين، والمراقبة الخارجية مفعّلة وجُرّبت بإيقاف الخادم دقيقتين.
- [ ] المخزن في مكان آخر غير الخادم، وفيه الاحتفاظ بالإصدارات أو القفل.
- [ ] **اختبار استعادة واحد ناجح** (القسم 11) ومسجَّل بمدته.
- [ ] قائمة «ما يُحفظ خارج الخادم» عند المالك، وفتح بها نسخة restic بنفسه أو أمامه.

**الإيصال**
- [ ] إيصال تجريبي طُبع بالمقاسين (A4 و80 مم)، ورمزه تحقق من هاتف خارج شبكة المدرسة.
- [ ] الإيصالات التجريبية لا تبقى: لا حذف لإيصال معتمد، فتُعاد القاعدة فارغة (أوقف `tabshora`، ثم `dropdb tabshora`، ثم `CREATE DATABASE` وما بعده من `setup.sql`، ثم الترحيلات والمدرسة والمالك، ثم نسخة كاملة) قبل أول إيصال حقيقي. **هذه آخر مرة تُحذف فيها قاعدة الإنتاج.**
