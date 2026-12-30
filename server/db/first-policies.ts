import type { Bilingual } from '../lib/homepage.js'
import { policyKey, policySlugs, type PolicySlug } from '../lib/policies.js'

// The reviewed policy text that staff start from. The [square brackets] are details the store still has to give,
// and a page cannot be published while one is left. The migration reads this once, so later edits here change nothing.
const text: Record<PolicySlug, Bilingual> = {
  shipping: {
    ar: `
<p>توضّح هذه الصفحة شروط التوصيل داخل الكويت.</p>
<h2>موعد التوصيل المتوقع</h2>
<p><strong>{deliveryEstimate}</strong></p>
<p>يظهر لك موعد التوصيل المتوقع عند إتمام الشراء وقبل الدفع. وإذا توقعنا تأخيرًا، فسنتواصل معك.</p>
<h2>رسوم التوصيل</h2>
<p>تحدّد شركة التوصيل Armada الرسوم حسب عنوانك. وإذا تعذّر الحصول على الرسوم من الشركة، نعرض مبلغًا ثابتًا بجانبه كلمة «تقديري». تظهر لك الرسوم عند إتمام الشراء قبل تقديم طلبك.</p>
<h2>تتبّع الطلب</h2>
<p>اختر «تتبّع الطلب» لمعرفة المراحل التي يمر بها طلبك. وبعد أن يستلم المندوب طلبك من الفرع، يظهر لك أيضًا خيار «تتبّع المندوب» إذا وفّرت شركة التوصيل الرابط.</p>
<p><strong>إذا طلبت كضيف، فاحتفظ برابط «تتبّع الطلب» في صفحة تأكيد الطلب.</strong> هذا الرابط هو وسيلتك الوحيدة لمتابعة طلبك، ولا نرسله إليك.</p>
<h2>الدفع عند الاستلام</h2>
<p>يمكنك الدفع للمندوب نقدًا إذا لم يتجاوز مجموع طلبك <strong>{cashOrderLimit} د.ك</strong> بعد احتساب الخصومات ورسوم التوصيل. لا نفرض رسومًا إضافية على الدفع عند الاستلام.</p>
<p>بعد تسجيل حالتَي رفض على رقم الهاتف نفسه، نوقف الدفع عند الاستلام لهذا الرقم. ويشمل الرفض الامتناع عن استلام الطلب أو دفع قيمته. يظل بإمكانك الدفع إلكترونيًا، ويمكن لموظفينا إعادة تفعيل الدفع عند الاستلام.</p>
<h2>إذا تعذّر التوصيل</h2>
<p>تحقّق من رقم هاتفك وعنوانك قبل تقديم طلبك. إذا تعذّر على المندوب التواصل معك أو كان العنوان غير صحيح، فسنتواصل معك لتحديد موعد آخر للتوصيل أو لإلغاء الطلب.</p>
<h2>تأخّر التوصيل</h2>
<p>إذا مضى أكثر من ١٤ يومًا على موعد التوصيل المتفق عليه ولم يصلك طلبك، فيمكنك إلغاؤه واسترداد المبلغ كاملًا، ما لم تتفق معنا على موعد لاحق للتوصيل.</p>
`,
    en: `
<p>This page covers delivery within Kuwait.</p>
<h2>Delivery estimate</h2>
<p><strong>{deliveryEstimate}</strong></p>
<p>You'll see the delivery estimate at checkout before you pay. If we expect a delay, we'll contact you.</p>
<h2>Delivery fee</h2>
<p>Armada calculates the delivery fee based on your address. If we can't get a fee from Armada, we show a standard fee marked "estimated". You'll see the fee at checkout before you place your order.</p>
<h2>Track your order</h2>
<p>Select <strong>Track order</strong> to see each stage of your order. Once the courier collects it, you'll also see <strong>Track courier</strong> if the courier provides a link.</p>
<p><strong>If you ordered as a guest, save the Track order link on the confirmation page.</strong> It's the only way to check your order's progress. We don't send you this link.</p>
<h2>Cash on delivery</h2>
<p>You can pay the courier in cash if your order total is <strong>{cashOrderLimit} KWD or less</strong> after discounts and delivery fees. There's no extra fee for cash on delivery.</p>
<p>We block cash on delivery after two refused deliveries on the same phone number. A refusal means the recipient declined to accept the order or pay for it. You can still pay online. Our staff can restore cash on delivery.</p>
<h2>If we can't deliver</h2>
<p>Check your phone number and address before you place your order. If the courier can't reach you or the address is incorrect, we'll contact you to arrange another delivery or cancel the order.</p>
<h2>Late delivery</h2>
<p>If more than 14 days have passed since the agreed delivery date and you're still waiting for your order, you can cancel it for a full refund. This applies unless you've agreed to a later date with us.</p>
`,
  },
  international: {
    ar: `
<p>نشحن الطلبات الدولية من الكويت مع شركة Pack N Move إلى الدول التي تظهر في صفحة إتمام الشراء.</p>
<h2>الرسوم وموعد التوصيل</h2>
<p>تعتمد رسوم الشحن على الدولة ووزن الطرد. تظهر لك الرسوم وموعد التوصيل المتوقع قبل الدفع.</p>
<p>ندرج الأسعار ونحصّلها بالدينار الكويتي. قد يختلف المبلغ التقريبي بعملتك عن المبلغ الذي يخصمه البنك.</p>
<h2>الرسوم الجمركية والضرائب</h2>
<p>توضّح صفحة إتمام الشراء ما إذا كان السعر يشمل رسوم الاستيراد والضرائب. إذا لم تكن مشمولة، تدفعها أنت لشركة الشحن أو الجمارك قبل استلام الطرد.</p>
<h2>المنتجات التي لا يمكننا شحنها</h2>
<p>تقيّد بعض الدول وشركات الشحن العطور الكحولية وخشب العود. نخبرك في السلة وعند إتمام الشراء إذا كان منتج في طلبك لا يُشحن إلى دولتك.</p>
<h2>الإرجاع من خارج الكويت</h2>
<p>أخبرنا خلال {returnDays} يومًا من استلام طلبك إذا أردت إرجاع منتج مختوم بحالته الأصلية. انتظر تعليماتنا قبل إرساله.</p>
<p>تدفع أنت تكلفة شحن الإرجاع. لا نردّ رسوم الشحن الأصلية أو رسوم الاستيراد والضرائب، إلا إذا وصلك منتج تالف أو معيب أو مختلف عمّا طلبت.</p>
<p>لا يمكن إرجاع هذه المنتجات عبر الحدود: [قائمة المنتجات، تُؤكد مع شركة الشحن].</p>
<h2>الطرود المفقودة أو التالفة</h2>
<p>أرسل إلينا رقم طلبك وصورًا للطرد خلال [عدد الأيام التي تقبل فيها شركة الشحن المطالبات] من استلامه.</p>
`,
    en: `
<p>We ship international orders from Kuwait with Pack N Move to the countries listed at checkout.</p>
<h2>Shipping fee and delivery estimate</h2>
<p>The shipping fee depends on the country and the weight of your parcel. You'll see the fee and the delivery estimate before you pay.</p>
<p>We list and charge prices in Kuwaiti dinars. The approximate total in your currency can differ from the amount your bank charges.</p>
<h2>Import duties and taxes</h2>
<p>Checkout states whether the price includes import duties and taxes. If it doesn't, you pay them to the courier or customs before you receive the parcel.</p>
<h2>Products we can't ship</h2>
<p>Some countries and couriers restrict alcohol-based perfumes and agarwood. Your cart and checkout tell you if a product can't go to your country.</p>
<h2>Returns from outside Kuwait</h2>
<p>Tell us within {returnDays} days of delivery if you want to return a sealed product in its original condition. Wait for our instructions before you send it.</p>
<p>You pay for return shipping. We don't refund the original shipping fee, import duties or taxes unless a product arrives damaged or faulty, or you receive the wrong product.</p>
<p>These products can't be returned across borders: [list of products, to be confirmed with the courier].</p>
<h2>Lost or damaged parcels</h2>
<p>Send us your order number and photos of the parcel within [number of days the courier accepts claims] of delivery.</p>
`,
  },
  returns: {
    ar: `
<p>يمكنك إرجاع المنتج <strong>خلال {returnDays} يومًا من تاريخ استلامه</strong> بشرط أن تبقى عبوته مختومة وأن يكون بحالته وقت الشراء.</p>
<h2>طريقة الإرجاع</h2>
<p>أحضر المنتج ورقم طلبك إلى [الفرع أو الفروع التي تستقبل المرتجعات، مع أوقات العمل].</p>
<p>تجد رقم طلبك في الفاتورة. وإذا طلبت كضيف، يبقى رابط الفاتورة صالحًا حتى مرور ٣٠ يومًا على استلام الطلب.</p>
<h2>استرداد المبلغ</h2>
<p>نُتمّ إجراءات الاسترداد في الفرع. نعيد لك المبلغ بطريقة الدفع التي استخدمتها، إلا إذا وافقت على طريقة أخرى. لا نفرض رسومًا على الإرجاع.</p>
<h2>إذا وصلك منتج تالف أو معيب أو مختلف عمّا طلبت</h2>
<p><strong>لك أن تختار بين استبدال المنتج واسترداد المبلغ</strong> حتى لو كانت العبوة مفتوحة.</p>
<p>أرسل إلينا رقم طلبك وصورة للمنتج.</p>
`,
    en: `
<p>You can return a product <strong>within {returnDays} days of delivery</strong> if it's still sealed and in the same condition as when you bought it.</p>
<h2>How to return a product</h2>
<p>Bring the product and your order number to [branch or branches that accept returns, with opening hours].</p>
<p>You'll find your order number on your invoice. If you ordered as a guest, your invoice link works until 30 days after delivery.</p>
<h2>Refunds</h2>
<p>We process your refund at the branch. We use your original payment method unless you agree to another one. We don't charge a return fee.</p>
<h2>Damaged, faulty or incorrect products</h2>
<p>If a product arrives damaged or faulty, or you receive the wrong product, <strong>you can choose a replacement or a refund</strong>. This applies even if the product is open.</p>
<p>Send us your order number and a photo of the product.</p>
`,
  },
  privacy: {
    ar: `
<p>آخر تحديث: [التاريخ]</p>
<h2>البيانات التي نجمعها</h2>
<p>نجمع في البحر للعطور البيانات التالية:</p>
<ul>
<li><strong>الطلبات.</strong> اسمك وبريدك الإلكتروني ورقم هاتفك وعنوان التوصيل وملاحظاتك على الطلب والمنتجات التي تطلبها. وإذا حدّدت موقعًا على الخريطة، نحفظه أيضًا.</li>
<li><strong>الحسابات.</strong> اسمك وبريدك الإلكتروني ورقم هاتفك وعناوينك المحفوظة والمنتجات في المفضلة. نحفظ كلمة المرور بصيغة لا يمكننا قراءتها.</li>
<li><strong>التقييمات.</strong> تقييمك وتعليقك. عند نشر تقييمك، لا نعرض من اسمك سوى الاسم الأول والحرف الأول من اسم العائلة. وإذا لم يكن اسمك واضحًا، نعرض كلمة «عميل» بدلًا منه.</li>
<li><strong>الرسائل.</strong> البيانات التي ترسلها إلينا عبر نموذج التواصل أو واتساب.</li>
<li><strong>رفض الاستلام.</strong> نسجّل رفض استلام الطلب أو دفع قيمته مع رقم الهاتف الوارد في الطلب.</li>
</ul>
<p>تدفع إلكترونيًا عبر صفحة UPayments. لا يصلنا رقم بطاقتك كاملًا ولا نحفظه.</p>
<h2>كيف نستخدم بياناتك</h2>
<p>نستخدم بياناتك لتحصيل قيمة الطلب وتوصيله، وإرسال الفاتورة، والرد على استفساراتك، ومعالجة طلبات الإرجاع، ومنع إساءة استخدام الدفع عند الاستلام. لا نبيع بياناتك.</p>
<h2>من يتلقى بياناتك؟</h2>
<p>نشارك مع كل شركة ما تحتاج إليه فقط لأداء عملها:</p>
<ul>
<li>تتولى <strong>UPayments</strong> تحصيل المدفوعات الإلكترونية. نرسل إليها رقم العميل واسمك وبريدك الإلكتروني ورقم هاتفك وعنوانك المحفوظ والمنتجات التي تطلبها ومجموع الطلب.</li>
<li>تتولى <strong>Armada</strong> توصيل طلبك. نرسل إليها اسمك ورقم هاتفك وعنوانك أو موقعك على الخريطة وقيمة الطلب. ونبيّن لها ما إذا كنت قد دفعت أو ستدفع نقدًا عند الاستلام.</li>
<li>تتولى <strong>Pack N Move</strong> شحن الطلبات إلى خارج الكويت. نرسل إليها اسم المستلم ورقم هاتفه وبريدك الإلكتروني وعنوان التوصيل والمنتجات التي تطلبها وقيمتها. وتستخدم الجمارك هذه البيانات أيضًا.</li>
<li>تصل إلى موظفينا عبر <strong>Kapso وواتساب</strong> تنبيهات الطلبات الجديدة ورسائل نموذج التواصل. يتضمن التنبيه اسمك وبريدك الإلكتروني وعنوان التوصيل والمنتجات التي تطلبها ومجموع الطلب. وتشمل رسالة التواصل كل ما تدخله في النموذج.</li>
<li>تستخدم <strong>Resend</strong> بريدك الإلكتروني لإرسال رسائل إعادة تعيين كلمة المرور وروابط الفواتير. وتتلقى اسمك أيضًا عند إرسال رسالة إعادة تعيين كلمة المرور.</li>
<li>عند البحث عن عنوان، يرسل خادمنا نص البحث إلى <strong>OpenStreetMap Nominatim</strong> من دون عنوان IP الخاص بك.</li>
<li>تساعدنا <strong>Sentry</strong> على إصلاح المشكلات. تتلقى تقارير الأخطاء في المتصفح والخادم وعيّنة بنسبة ١٠٪ من بيانات أداء الصفحات. قد تتضمن التقارير عنوان IP الخاص بك ونوع المتصفح. وتعمل هذه الخدمة حتى إذا رفضت ملفات تعريف الارتباط الاختيارية.</li>
<li>تحفظ <strong>Backblaze B2</strong> نسخًا احتياطية من قاعدة بياناتنا.</li>
</ul>
<p>عند استخدام نموذج الشكاوى أو نموذج طلب اتفاقية عدم إفصاح، يفتح واتساب على جهازك وتظهر رسالتك جاهزة للإرسال. لا تصل بيانات هذين النموذجين إلى خادمنا. لإيصال رسالتك إلينا، اختر «إرسال» في واتساب.</p>
<p>تحتفظ بعض هذه الشركات ببيانات خارج الكويت. ونزوّد الجهات الرسمية بالبيانات عندما يُلزمنا القانون بذلك.</p>
<h2>ملفات تعريف الارتباط والتخزين في المتصفح</h2>
<p>يحتاج المتجر إلى حفظ بعض البيانات في متصفحك لتسجيل الدخول واستخدام سلة التسوق وإتمام الدفع وحفظ خيارك بشأن ملفات تعريف الارتباط. ونحفظ في متصفحك أيضًا اللغة التي اخترتها والمنتجات في المفضلة والمنتجات التي شاهدتها مؤخرًا.</p>
<p>لا نحمّل الأدوات التالية إلا إذا اخترت «قبول»:</p>
<ul>
<li>نستخدم <strong>Google Analytics</strong> لقياس عدد الزيارات والطلبات وسرعة تحميل الصفحات.</li>
<li>نستخدم <strong>Microsoft Clarity</strong> لتسجيل مواضع نقر الزوّار وكيفية تمريرهم للصفحات.</li>
<li>نستخدم <strong>Google Ads وMeta Pixel وTikTok Pixel</strong> لعرض إعلانات تناسبك ومعرفة أيّها يؤدي إلى زيارة المتجر أو تقديم طلب.</li>
</ul>
<p>يمكنك التسوّق من دون هذه الأدوات. لتغيير اختيارك، افتح «إعدادات ملفات تعريف الارتباط» أسفل الصفحة. ولسحب موافقتك، اختر «رفض».</p>
<h2>روابط الإعلانات والمنشورات</h2>
<p>قد يتضمن رابط المتجر المصدر أو الوسيط أو اسم الحملة. يحتفظ متصفحك بهذه البيانات لمدة ٣٠ يومًا. وإذا زرت المتجر عبر رابط آخر من هذا النوع، تحلّ بياناته محلّ البيانات السابقة.</p>
<p>عند تقديم طلبك، نحفظ هذه البيانات معه لنعرف أيّ الروابط أدّى إلى الطلب. نحفظها <strong>حتى إذا رفضت ملفات تعريف الارتباط الاختيارية</strong>.</p>
<p>لا نرسل بيانات الرابط المحفوظة مع طلبك إلى Google أو Meta أو TikTok أو Microsoft.</p>
<p>إذا اخترت «قبول»، تعمل أدوات هذه الشركات على الصفحة ويمكنها قراءة عنوانها. وقد يتضمّن العنوان البيانات نفسها. وإذا اخترت «رفض»، فلا نحمّل هذه الأدوات.</p>
<h2>مدة الاحتفاظ ببياناتك</h2>
<ul>
<li>نحتفظ بسجلات الطلبات لمدة [5 سنوات، يُؤكد مع المحامي أو المحاسب].</li>
<li>نحتفظ بحسابك حتى تطلب منّا حذفه.</li>
<li>نحذف النسخ الاحتياطية المحلية من قاعدة بياناتنا بعد ٧ أيام، والنسخ المحفوظة لدى Backblaze B2 بعد ٣٠ يومًا.</li>
</ul>
<h2>خياراتك</h2>
<p>يمكنك تعديل اسمك ورقم هاتفك وعناوينك في ملفك الشخصي.</p>
<p>راسلنا على [البريد الإلكتروني] لطلب نسخة من بياناتك أو تصحيحها أو حذف حسابك. يتولى موظفونا حذف الحساب، ولا يمكنك حذفه بنفسك. وقد يُلزمنا القانون بالاحتفاظ ببعض سجلات الطلبات.</p>
`,
    en: `
<p>Last updated: [date]</p>
<h2>What we collect</h2>
<p>At Al Bahar Perfumes, we collect the following information:</p>
<ul>
<li><strong>Orders.</strong> Your name, email address, phone number, delivery address, order notes and the products you order. If you mark a location on the map, we collect that too.</li>
<li><strong>Accounts.</strong> Your name, email address, phone number, saved addresses and saved products. We store your password in a form we can't read.</li>
<li><strong>Reviews.</strong> Your rating and comment. When we publish your review, we show only your first name and the first letter of your family name. If your name is unclear, we show "Customer" instead.</li>
<li><strong>Messages.</strong> The details you send us through the contact form or on WhatsApp.</li>
<li><strong>Refused deliveries.</strong> If someone refuses to accept or pay for a delivery, we record the refusal with the phone number on the order.</li>
</ul>
<p>You make online payments on the UPayments page. We never receive or store your full card number.</p>
<h2>How we use your information</h2>
<p>We use your information to take payment, deliver your order, send your invoice, answer your questions, handle returns and prevent misuse of cash on delivery. We don't sell your information.</p>
<h2>Who receives your information</h2>
<p>We share only the information each company needs for its work:</p>
<ul>
<li><strong>UPayments</strong> handles online payments. It receives your customer ID, name, email address, phone number, saved address, the products you order and the order total.</li>
<li><strong>Armada</strong> delivers your order. It receives your name, phone number, address or map location, the order amount and whether you've paid or will pay in cash on delivery.</li>
<li><strong>Pack N Move</strong> ships orders outside Kuwait. It receives the recipient's name and phone number, your email address, the delivery address, the products you order and their value. Customs also use these details.</li>
<li><strong>Kapso and WhatsApp</strong> send new order alerts and contact form messages to our staff. Alerts include your name, email address, delivery address, the products you order and the order total. Contact form messages include everything you enter in the form.</li>
<li><strong>Resend</strong> uses your email address to send password reset emails and invoice links. It also receives your name for password reset emails.</li>
<li><strong>OpenStreetMap Nominatim</strong> receives the text you enter when you search for an address. Our server sends the search without your IP address.</li>
<li><strong>Sentry</strong> helps us fix problems. It receives browser and server error reports and a 10% sample of page performance data. Reports may include your IP address and browser type. Sentry runs even if you reject optional cookies.</li>
<li><strong>Backblaze B2</strong> stores backups of our database.</li>
</ul>
<p>The complaints and non-disclosure agreement forms open WhatsApp on your device with the message filled in. Our server doesn't receive these forms. To send us the message, select <strong>Send</strong> in WhatsApp.</p>
<p>Some of these companies store information outside Kuwait. We also share information with the authorities when the law requires it.</p>
<h2>Cookies and browser storage</h2>
<p>The shop needs to store some data in your browser for sign-in, your cart, payment and your choice of cookies. It also uses this storage to remember your language, saved products and recently viewed products.</p>
<p>We load these tools only if you select <strong>Accept</strong>:</p>
<ul>
<li><strong>Google Analytics</strong> measures visits, orders and page speed.</li>
<li><strong>Microsoft Clarity</strong> records how visitors click and scroll.</li>
<li><strong>Google Ads, Meta Pixel and TikTok Pixel</strong> show you relevant ads and measure which ads lead to visits and orders.</li>
</ul>
<p>You can shop without these tools. To change your choice, open <strong>Cookie settings</strong> at the bottom of the page. Select <strong>Reject</strong> to withdraw your consent.</p>
<h2>Links from ads and posts</h2>
<p>Links to our shop can include a source, a medium or a campaign name. Your browser keeps these details for 30 days. If you follow another such link, its details replace the previous ones.</p>
<p>When you place an order, we save these details with it to see which links lead to orders. We do this <strong>even if you reject optional cookies</strong>.</p>
<p>We don't send the link details saved with your order to Google, Meta, TikTok or Microsoft.</p>
<p>If you select <strong>Accept</strong>, these companies' tools run on the page and can read its address. The address may contain the same details. If you select <strong>Reject</strong>, these tools don't load.</p>
<h2>How long we keep your information</h2>
<ul>
<li>We keep order records for [5 years, to confirm with your lawyer or accountant].</li>
<li>We keep your account until you ask us to delete it.</li>
<li>We delete local database backups after 7 days and backups on Backblaze B2 after 30 days.</li>
</ul>
<h2>Your choices</h2>
<p>You can update your name, phone number and addresses in your profile.</p>
<p>Email [email] to request a copy of your information, ask us to correct it or have our staff delete your account. You can't delete your account yourself. We may need to keep some order records by law.</p>
`,
  },
  terms: {
    ar: `
<p>تسري هذه الشروط عند استخدام موقعنا أو تقديم طلب عبره.</p>
<p>آخر تحديث: [التاريخ]</p>
<h2>من نحن</h2>
<p>تدير هذا الموقع [اسم الشركة المسجل] تحت الاسم التجاري «البحر للعطور».</p>
<ul>
<li>رقم السجل التجاري: [الرقم]</li>
<li>العنوان: مدينة الكويت، القبلة، المباركية، قطعة ٧، شارع عبدالله السالم، قسيمة تجارية رقم ٩٦، مجمع الحفيز، الدور الأرضي، محل ٢</li>
<li>الهاتف وواتساب: {phone}</li>
<li>البريد الإلكتروني: [البريد الإلكتروني]</li>
</ul>
<h2>المنتجات</h2>
<p>نصف منتجاتنا بأكبر قدر ممكن من الدقة. وقد تختلف المنتجات الطبيعية، مثل خشب العود ودهن العود، في اللون والرائحة باختلاف الدفعة. وقد تظهر الألوان بدرجات مختلفة حسب الشاشة.</p>
<h2>الأسعار</h2>
<p>جميع الأسعار بالدينار الكويتي. عند إتمام الشراء، تظهر لك رسوم التوصيل ومجموع الطلب شاملًا هذه الرسوم قبل تقديم طلبك.</p>
<p>إذا تغيّر السعر أثناء إتمام الشراء، نعرض لك المجموع الجديد قبل تقديم طلبك. ولا يسري أي تغيير في الأسعار على طلب سبق أن قدّمته.</p>
<h2>التخفيضات وأكواد الخصم</h2>
<p>يُطبّق السعر المخفّض تلقائيًا طوال فترة التخفيض.</p>
<p>أدخل كود الخصم عند إتمام الشراء. قد يكون للكود تاريخ بدء أو تاريخ انتهاء أو حد أدنى لقيمة الطلب أو حد أقصى لعدد مرات الاستخدام. ولا تشمل أكواد الخصم المنتجات المخفّضة إلا إذا ذكرنا خلاف ذلك.</p>
<h2>تقديم الطلب</h2>
<p>اختر منتجاتك وأدخل بياناتك، ثم راجع المجموع واختر طريقة الدفع. يمكنك تعديل طلبك في أي وقت قبل تقديمه.</p>
<ul>
<li><strong>الدفع الإلكتروني.</strong> تظهر حالة طلبك أولًا على أنها «بانتظار الدفع»، وتتغيّر إلى «مؤكد» عند استلام المبلغ. إذا لم نتلقَّ المبلغ، نلغي الطلب بعد نحو ٣٠ دقيقة من وقت تقديمه.</li>
<li><strong>الدفع عند الاستلام.</strong> نؤكد طلبك فور تقديمه.</li>
</ul>
<h2>الدفع</h2>
<p>تتولى UPayments تحصيل المدفوعات الإلكترونية. اختر إحدى طرق الدفع المعروضة عند إتمام الشراء. ويمكنك أيضًا الدفع للمندوب نقدًا إذا كان خيار الدفع عند الاستلام متاحًا.</p>
<h2>إلغاء الطلب</h2>
<p>تواصل معنا <strong>قبل أن يستلم المندوب طلبك من الفرع</strong> وسنلغيه. إذا كنت قد دفعت، فسنعيد لك المبلغ كاملًا. وبعد استلامك الطلب، تسري سياسة الإرجاع.</p>
<p>إذا لم يتوفر أحد المنتجات بعد تقديم طلبك، فسنتواصل معك لنخيّرك بين منتج آخر واسترداد المبلغ كاملًا.</p>
<h2>التوصيل والإرجاع</h2>
<p>تشمل هذه الشروط <a href="/shipping">سياسة الشحن</a> و<a href="/returns">سياسة الإرجاع</a>.</p>
<h2>حسابك</h2>
<p>حافظ على سرية كلمة المرور وحدّث بياناتك عند تغيّرها. أخبرنا إذا كنت تعتقد أن شخصًا آخر استخدم حسابك.</p>
<h2>التقييمات</h2>
<p>يراجع موظفونا التقييمات والتعليقات قبل الموافقة على نشرها. لا ننشر أي تقييم مسيء أو غير صحيح أو لا يتعلق بالمنتج.</p>
<h2>محتوى الموقع</h2>
<p>تعود ملكية النصوص والصور ومقاطع الفيديو والشعارات على هذا الموقع إلى البحر للعطور، أو نستخدمها بإذن من أصحابها. يلزمك الحصول على موافقتنا الخطية لنسخها لأغراض تجارية.</p>
<h2>الشكاوى</h2>
<p>أرسل إلينا شكواك عبر واتساب مع رقم طلبك. يمكنك مراسلتنا مباشرة أو تعبئة نموذج <a href="/complaints">الشكاوى</a>. يفتح النموذج واتساب وتظهر رسالتك جاهزة للإرسال. اختر «إرسال» في واتساب لتقديم شكواك.</p>
<p>سنرد عليك خلال [عدد] أيام عمل.</p>
<h2>القانون الكويتي وتعديل الشروط</h2>
<p>تخضع هذه الشروط للقانون الكويتي، وتبقى لك جميع الحقوق التي يكفلها لك القانون.</p>
<p>إذا عدّلنا هذه الشروط، فسننشر النسخة الجديدة هنا. وتسري على طلبك الشروط المعمول بها يوم تقديمه.</p>
`,
    en: `
<p>These terms apply when you use our website or place an order on it.</p>
<p>Last updated: [date]</p>
<h2>Who we are</h2>
<p>[registered company name] operates this website under the trade name Al Bahar Perfumes.</p>
<ul>
<li>Commercial registration number: [number]</li>
<li>Address: Shop 2, Ground Floor, Al-Hafeez Building, Commercial Building 96, Abdulla Al Salem Street, Block 7, Al-Mubarakiya, Al-Qibla, Kuwait City</li>
<li>Phone and WhatsApp: {phone}</li>
<li>Email: [email]</li>
</ul>
<h2>Products</h2>
<p>We describe our products as accurately as we can. Natural products such as oud wood and oud oils can vary in colour and scent between batches. Colours can also look different on different screens.</p>
<h2>Prices</h2>
<p>All prices are in Kuwaiti dinars. At checkout, you'll see the delivery fee and the total including delivery before you place your order.</p>
<p>If a price changes during checkout, we'll show you the new total before you place your order. Later price changes won't affect an order you've already placed.</p>
<h2>Sales and discount codes</h2>
<p>Sale prices apply automatically for the duration of the Sale.</p>
<p>Enter your discount code at checkout. A code may have a start date, an end date, a minimum order amount or a limit on the number of uses. Discount codes don't apply to items on Sale unless we say otherwise.</p>
<h2>Placing an order</h2>
<p>Choose your products, enter your details, review the total and choose how to pay. You can make changes until you place your order.</p>
<ul>
<li><strong>Online payment.</strong> Your order appears as <strong>Placed</strong> until we receive your payment. It then changes to <strong>Confirmed</strong>. If we haven't received payment, we cancel the order about 30 minutes after you place it.</li>
<li><strong>Cash on delivery.</strong> We confirm your order as soon as you place it.</li>
</ul>
<h2>Payment</h2>
<p>UPayments handles online payments. Choose one of the payment methods shown at checkout. You can also pay the courier in cash if cash on delivery is available.</p>
<h2>Cancelling an order</h2>
<p>Contact us <strong>before the courier collects your order</strong> and we'll cancel it. If you've paid, we'll refund you in full. After delivery, our returns policy applies.</p>
<p>If a product is unavailable after you place your order, we'll contact you to offer another product or a full refund.</p>
<h2>Delivery and returns</h2>
<p>Our <a href="/shipping">shipping policy</a> and <a href="/returns">returns policy</a> form part of these terms.</p>
<h2>Your account</h2>
<p>Keep your password private and your details up to date. Tell us if you think someone else has used your account.</p>
<h2>Reviews</h2>
<p>Our staff review and approve comments and ratings before publication. We don't publish reviews that are abusive, false or unrelated to the product.</p>
<h2>Website content</h2>
<p>Al Bahar Perfumes owns the text, photos, videos and logos on this website or uses them with permission. You need our written permission to copy them for commercial use.</p>
<h2>Complaints</h2>
<p>Send us your complaint on WhatsApp with your order number. You can write to us directly or use the <a href="/complaints">Complaints</a> form. The form opens WhatsApp with your message ready. Select <strong>Send</strong> in WhatsApp to submit your complaint.</p>
<p>We'll reply within [number] working days.</p>
<h2>Kuwaiti law and changes to these terms</h2>
<p>Kuwaiti law applies to these terms. You keep all your rights under Kuwaiti law.</p>
<p>If we change these terms, we'll publish the new version here. The terms in effect on the day you place your order apply to that order.</p>
`,
  },
}
/** The client's own policy, public from the start. */
const returns: Bilingual = {
  ar: '<p>يمكن إرجاع المنتجات المغلقة بحالتها الأصلية خلال {returnDays} يومًا من الاستلام. في الفرع، نردّ لك المبلغ بنفس طريقة الدفع، إلا إذا وافقت على طريقة أخرى.</p>',
  en: '<p>Return sealed products in their original condition within {returnDays} days of delivery. At the branch, we refund you using your original payment method unless you agree to another one.</p>',
}
const section = ({ ar, en }: Bilingual) => JSON.stringify([
  { type: 'rich-text', hidden: false, content: { ar: ar.replaceAll('\n', ''), en: en.replaceAll('\n', '') } },
])

export const firstPolicies = policySlugs.map(slug => ({
  key: policyKey(slug), draft: section(text[slug]), published: slug === 'returns' ? section(returns) : null,
}))
