# منازل الجودة العالية (الدفعة 1)
- جديدة: houses/{Small_House,Medium_House,Large_Villa}_HQ{,_LOD1,_LOD2}.glb و tools/build_hq_houses.py
- معدّلة: world_extras.js (setHouseHQ) و index.html (سطر ربط بالمستوى العالي)
- الأصلية لم تتغير: تُستخدم في المتوسط والمنخفض. لا تغيير في المواقع أو التصادم.
- اختبارات: توليد الملفات + node --check فقط. لم يُختبر داخل اللعبة ولا بصرياً.
- حدود: الخامات لون فقط (المحمّل لا يقرأ PBR/Normal).
