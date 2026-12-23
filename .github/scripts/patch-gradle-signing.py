"""CI 专用：给 `tauri android init` 生成的 Gradle 工程注入 release 签名配置。

对应官方文档 https://v2.tauri.app/distribute/sign/android/
在 src-tauri/gen/android/ 目录下执行（keystore.properties 由 workflow 生成）。
若 Tauri 升级导致模板结构变化，脚本会明确报错并提示手工配置。
"""
from pathlib import Path

p = Path("app/build.gradle.kts")
s = p.read_text(encoding="utf-8")

if "signingConfigs" in s:
    print("已存在 signingConfigs，跳过注入")
else:
    if "import java.io.FileInputStream" not in s:
        s = "import java.io.FileInputStream\n" + s

    i = s.find("buildTypes {")
    if i < 0:
        raise SystemExit("未找到 buildTypes 块，请参考 Tauri Android 签名文档手工配置")
    indent = s[s.rfind("\n", 0, i) + 1 : i]

    block = f'''{indent}signingConfigs {{
{indent}    create("release") {{
{indent}        val keystorePropertiesFile = rootProject.file("keystore.properties")
{indent}        val keystoreProperties = Properties()
{indent}        if (keystorePropertiesFile.exists()) {{
{indent}            keystoreProperties.load(FileInputStream(keystorePropertiesFile))
{indent}        }}
{indent}        keyAlias = keystoreProperties["keyAlias"] as String
{indent}        keyPassword = keystoreProperties["password"] as String
{indent}        storeFile = file(keystoreProperties["storeFile"] as String)
{indent}        storePassword = keystoreProperties["password"] as String
{indent}    }}
{indent}}}

'''
    s = s[: s.rfind("\n", 0, i) + 1] + block + s[s.rfind("\n", 0, i) + 1 :]

    for pat in ('getByName("release") {', "release {"):
        if pat in s:
            s = s.replace(
                pat, pat + '\n' + indent + '        signingConfig = signingConfigs.getByName("release")', 1
            )
            break
    else:
        raise SystemExit("未找到 release buildType，请参考 Tauri Android 签名文档手工配置")

    p.write_text(s, encoding="utf-8")
    print("已注入 release signingConfig")
