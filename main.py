import os
import sys
import json
import ctypes
import winreg
import shutil
from datetime import datetime
import webview
from PIL import Image

# App Directories
APP_DIR = os.path.join(os.path.expanduser("~"), ".divico")
ICONS_DIR = os.path.join(APP_DIR, "icons")
CONFIG_PATH = os.path.join(APP_DIR, "config.json")

# Ensure directories exist
os.makedirs(ICONS_DIR, exist_ok=True)

class Api:
    def __init__(self):
        self._window = None
        self._load_config()

    def set_window(self, window):
        self._window = window

    def _load_config(self):
        if os.path.exists(CONFIG_PATH):
            try:
                with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                    self.config = json.load(f)
            except Exception:
                self.config = {"customized": {}}
        else:
            self.config = {"customized": {}}
            self._save_config()

    def _save_config(self):
        try:
            with open(CONFIG_PATH, "w", encoding="utf-8") as f:
                json.dump(self.config, f, indent=4)
        except Exception as e:
            print(f"Error saving config: {e}")

    def get_customized_extensions(self):
        self._load_config()
        # Return customized extensions list to frontend
        return list(self.config.get("customized", {}).values())

    def select_image_file(self):
        if not self._window:
            return None
        file_types = ('Image Files (*.png;*.jpg;*.jpeg;*.webp;*.bmp)', 'All files (*.*)')
        result = self._window.create_file_dialog(webview.OPEN_DIALOG, file_types=file_types)
        if result and len(result) > 0:
            return result[0]
        return None

    def convert_to_ico(self, src_path, dest_path):
        try:
            with Image.open(src_path) as img:
                # Keep aspect ratio and convert to RGBA
                if img.mode != 'RGBA':
                    img = img.convert('RGBA')
                
                # Windows standard sizes for icons
                sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
                img.save(dest_path, format='ICO', sizes=sizes)
            return True
        except Exception as e:
            print(f"Error converting image to ICO: {e}")
            raise e

    def get_prog_id(self, ext):
        # 1. Check HKCU UserChoice
        try:
            user_choice_path = f"Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\{ext}\\UserChoice"
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, user_choice_path) as key:
                prog_id, _ = winreg.QueryValueEx(key, "ProgId")
                if prog_id:
                    return prog_id, False
        except FileNotFoundError:
            pass

        # 2. Check HKCU Software\Classes\.ext
        try:
            hkcu_class_path = f"Software\\Classes\\{ext}"
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, hkcu_class_path) as key:
                prog_id, _ = winreg.QueryValueEx(key, "")
                if prog_id:
                    return prog_id, False
        except FileNotFoundError:
            pass

        # 3. Check HKLM Software\Classes\.ext
        try:
            hklm_class_path = f"Software\\Classes\\{ext}"
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, hklm_class_path) as key:
                prog_id, _ = winreg.QueryValueEx(key, "")
                if prog_id:
                    return prog_id, False
        except FileNotFoundError:
            pass

        # 4. Fallback: Create a custom ProgId
        return f"divico_{ext[1:]}", True

    def get_original_icon(self, prog_id):
        # 1. Try to read from HKCU
        try:
            path = f"Software\\Classes\\{prog_id}\\DefaultIcon"
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, path) as key:
                val, _ = winreg.QueryValueEx(key, "")
                if val:
                    return val
        except FileNotFoundError:
            pass

        # 2. Try to read from HKLM
        try:
            path = f"Software\\Classes\\{prog_id}\\DefaultIcon"
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, path) as key:
                val, _ = winreg.QueryValueEx(key, "")
                if val:
                    return val
        except FileNotFoundError:
            pass

        return None

    def delete_key_recursive(self, root_key, subkey_path):
        try:
            with winreg.OpenKey(root_key, subkey_path, 0, winreg.KEY_ALL_ACCESS) as key:
                subkeys = []
                try:
                    i = 0
                    while True:
                        subkeys.append(winreg.EnumKey(key, i))
                        i += 1
                except OSError:
                    pass
                
                for sub in subkeys:
                    self.delete_key_recursive(root_key, f"{subkey_path}\\{sub}")
            
            winreg.DeleteKey(root_key, subkey_path)
        except FileNotFoundError:
            pass

    def apply_custom_icon(self, ext, image_path):
        try:
            # Format extension (must start with .)
            ext = ext.strip().lower()
            if not ext.startswith('.'):
                ext = '.' + ext
            
            if not ext or len(ext) < 2:
                return {"success": False, "msg": "Estensione non valida."}

            if not os.path.exists(image_path):
                return {"success": False, "msg": "File immagine non trovato."}

            # Define ICO path
            ico_name = f"{ext[1:]}_icon.ico"
            dest_ico_path = os.path.join(ICONS_DIR, ico_name)

            # Convert image
            self.convert_to_ico(image_path, dest_ico_path)

            # Get ProgID
            prog_id, is_new_prog_id = self.get_prog_id(ext)

            # Get current original icon value
            original_icon_value = self.get_original_icon(prog_id)

            # Registry writes under HKCU (safe, no admin required)
            # A. If we created a new ProgID, we must associate the extension with it in HKCU\Software\Classes\.ext
            if is_new_prog_id:
                ext_key = winreg.CreateKey(winreg.HKEY_CURRENT_USER, f"Software\\Classes\\{ext}")
                winreg.SetValueEx(ext_key, "", 0, winreg.REG_SZ, prog_id)
                winreg.CloseKey(ext_key)

            # B. Write the DefaultIcon key
            default_icon_path = f"Software\\Classes\\{prog_id}\\DefaultIcon"
            icon_key = winreg.CreateKey(winreg.HKEY_CURRENT_USER, default_icon_path)
            winreg.SetValueEx(icon_key, "", 0, winreg.REG_SZ, dest_ico_path)
            winreg.CloseKey(icon_key)

            # Update our config.json
            self.config["customized"][ext] = {
                "ext": ext,
                "prog_id": prog_id,
                "custom_prog_id_created": is_new_prog_id,
                "ico_path": dest_ico_path,
                "original_icon_value": original_icon_value,
                "date": datetime.now().isoformat()
            }
            self._save_config()

            # Refresh system icons
            # SHChangeNotify(SHCNE_ASSOCCHANGED = 0x08000000, SHCNF_IDLIST = 0x0000, None, None)
            ctypes.windll.shell32.SHChangeNotify(0x08000000, 0x0000, None, None)

            return {
                "success": True, 
                "msg": f"Icona per l'estensione {ext} applicata con successo! Le icone di sistema si stanno aggiornando..."
            }
        except Exception as e:
            return {"success": False, "msg": f"Errore durante l'applicazione dell'icona: {str(e)}"}

    def restore_default_icon(self, ext):
        try:
            ext = ext.strip().lower()
            if not ext.startswith('.'):
                ext = '.' + ext

            if not ext or len(ext) < 2:
                return {"success": False, "msg": "Estensione non valida."}

            custom_created = False
            ico_path = None
            original_icon_value = None
            
            # Check if we have tracking info in config
            if ext in self.config.get("customized", {}):
                info = self.config["customized"][ext]
                prog_id = info["prog_id"]
                custom_created = info["custom_prog_id_created"]
                ico_path = info["ico_path"]
                original_icon_value = info.get("original_icon_value")
            else:
                # If not tracked, try to resolve the ProgID dynamically
                prog_id, is_new = self.get_prog_id(ext)
                custom_created = prog_id.startswith("divico_")
                ico_name = f"{ext[1:]}_icon.ico"
                ico_path = os.path.join(ICONS_DIR, ico_name)
                # Try to get the original icon dynamically if we can
                original_icon_value = self.get_original_icon(prog_id)
                if original_icon_value and (ico_path in original_icon_value or "icons" in original_icon_value):
                    original_icon_value = None

            # 1. Restore DefaultIcon or delete HKCU override
            if original_icon_value:
                # Re-write the original icon value
                default_icon_path = f"Software\\Classes\\{prog_id}\\DefaultIcon"
                icon_key = winreg.CreateKey(winreg.HKEY_CURRENT_USER, default_icon_path)
                winreg.SetValueEx(icon_key, "", 0, winreg.REG_SZ, original_icon_value)
                winreg.CloseKey(icon_key)
            else:
                # Otherwise, delete DefaultIcon subkey under ProgId in HKCU completely
                default_icon_path = f"Software\\Classes\\{prog_id}\\DefaultIcon"
                self.delete_key_recursive(winreg.HKEY_CURRENT_USER, default_icon_path)

            # 2. If we created a custom ProgID, clean up the ProgID key and extension association in HKCU
            if custom_created:
                # Delete the custom ProgID key
                self.delete_key_recursive(winreg.HKEY_CURRENT_USER, f"Software\\Classes\\{prog_id}")
                # Delete the extension key in HKCU
                self.delete_key_recursive(winreg.HKEY_CURRENT_USER, f"Software\\Classes\\{ext}")

            # 3. Delete the local ico file if it exists
            if ico_path and os.path.exists(ico_path):
                try:
                    os.remove(ico_path)
                except Exception as e:
                    print(f"Error removing ico file: {e}")

            # 4. Remove from config
            if ext in self.config.get("customized", {}):
                del self.config["customized"][ext]
                self._save_config()

            # 5. Refresh system icons
            ctypes.windll.shell32.SHChangeNotify(0x08000000, 0x0000, None, None)

            return {
                "success": True, 
                "msg": f"Icona originale per l'estensione {ext} ripristinata con successo!"
            }
        except Exception as e:
            return {"success": False, "msg": f"Errore durante il ripristino dell'icona: {str(e)}"}


if __name__ == "__main__":
    api = Api()
    if hasattr(sys, '_MEIPASS'):
        current_dir = sys._MEIPASS
    else:
        current_dir = os.path.dirname(os.path.abspath(__file__))
    
    # In some setups, index.html might not be in the execution dir, so we point to absolute path
    html_path = os.path.join(current_dir, "index.html")
    
    # Create webview window
    window = webview.create_window(
        title="DivIco - Personalizzatore Icone Estensioni",
        url=html_path,
        js_api=api,
        width=950,
        height=700,
        resizable=True,
        min_size=(950, 700)
    )
    api.set_window(window)
    
    # Start webview
    icon_path = os.path.join(current_dir, "app_icon.ico")
    webview.start(debug=False, icon=icon_path)
