INSERT INTO accounts(name,display_order) VALUES
 ('الخزنة',1), ('حساب الشركة الرئيسي CIB',2), ('حساب التدريب',3), ('حساب عمر الشخصي',4);
INSERT INTO sources(name,display_order) VALUES
 ('تحويل',1), ('إيداع نقدي',2), ('أخرى',3);
INSERT INTO users(id,display_name,login_label,display_order,role) VALUES
 ('omar','عمر','عمر',1,'owner'),
 ('ahmed','أحمد','أحمد',2,'member'),
 ('member3','المستخدم الثالث','المستخدم الثالث',3,'member');
