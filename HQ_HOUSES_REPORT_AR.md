# منازل الجودة العالية (الدفعة 1)
- جديدة: houses/{Small_House,Medium_House,Large_Villa}_HQ{,_LOD1,_LOD2}.glb و tools/build_hq_houses.py
- معدّلة: world_extras.js (setHouseHQ) و index.html (سطر ربط بالمستوى العالي)
- الأصلية لم تتغير: تُستخدم في المتوسط والمنخفض. لا تغيير في المواقع أو التصادم.
- اختبارات: توليد الملفات + node --check فقط. لم يُختبر داخل اللعبة ولا بصرياً.
- حدود: الخامات لون فقط (المحمّل لا يقرأ PBR/Normal).

## الدفعة 2: متجر المزرعة والحيوانات
- جديد: store_assets/GeneralStore_VillageLife_HQ.glb و tools/build_hq_store.py
- معدّل: store_client.js و index.html. الساحة ومنطقة البيع والجهاز اللوحي لم تتغير.
- لا يوجد LOD للمتجر بعد. اختبارات: توليد + node --check فقط.

## الدفعة 3: محطة الوقود
- جديد: fuel_assets/Gas_Station_HQ.glb و tools/build_hq_fuel.py
- معدّل: fuel_client.js و index.html. التصادم والمضخات الأصلية ومنطق التعبئة لم تتغير.
- لا LOD للمحطة بعد. اختبارات: توليد + node --check فقط.

## الدفعة 4: معرض السيارات
- جديد: dealership_assets/Dealership_HQ_Overlay.glb و tools/build_hq_dealership.py
- معدّل: dealership_client.js و index.html. المبنى الأصلي والمركبات والمواقف لم تتغير.
- اختبارات: توليد + node --check فقط.

إصلاح 5: كانت تفاصيل متجر المزرعة منزاحة 3م، ونص اللافتة متداخلاً. صُحح الاثنان وفُحصا برسم معاينة خارج اللعبة.

دفعة 6: تبديل حسب المسافة (المتجر والمحطة يعودان للنموذج الأصلي الأخف بعد 80م، وإضافات المعرض تختفي بعد 100م). لم يُختبر داخل اللعبة.
