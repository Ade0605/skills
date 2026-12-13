from qready.lexer import code_view


def _same_shape(text, view):
    assert len(view) == len(text)
    assert [i for i, c in enumerate(text) if c == "\n"] == [i for i, c in enumerate(view) if c == "\n"]


def test_python_comments_strings_and_docstrings_are_blanked():
    text = 'x = hashlib.md5(b"rsa.generate_private_key(")  # ec.ECDH()\n"""ec.ECDH()\nmore"""\ny = 1\n'
    view = code_view(text, ".py")
    _same_shape(text, view)
    assert "hashlib.md5(" in view
    assert "rsa." not in view and "ECDH" not in view and "more" not in view
    assert "y = 1" in view


def test_python_imports_are_blanked_including_parenthesised():
    text = "import hashlib\nfrom a.b import (\n    X25519PrivateKey,\n)\nk = X25519PrivateKey.generate()\n"
    view = code_view(text, ".py")
    _same_shape(text, view)
    assert view.count("X25519PrivateKey") == 1
    assert "hashlib" not in view


def test_python_escaped_quotes_and_unterminated_string():
    text = 'a = "say \\"ec.ECDH()\\""\nb = "open\nc = ec.ECDH()\n'
    view = code_view(text, ".py")
    _same_shape(text, view)
    assert view.count("ec.ECDH()") == 1  # only line 3


def test_clike_comments_blanked_identifier_strings_kept_prose_blanked():
    text = ('// KeyPairGenerator.getInstance("RSA")\n'
            'String u = "http://example.com/a b";  /* MD5 */\n'
            'Signature.getInstance("SHA256withECDSA");\n'
            'String note = "use ECDsa.Create() instead";\n')
    view = code_view(text, ".java")
    _same_shape(text, view)
    assert "KeyPairGenerator" not in view and "MD5" not in view
    assert '"SHA256withECDSA"' in view
    assert "ECDsa" not in view and "example" not in view


def test_java_imports_and_csharp_usings_blanked_go_imports_kept():
    assert "MessageDigest" not in code_view("import java.security.MessageDigest;\n", ".java")
    assert "Cryptography" not in code_view("using System.Security.Cryptography;\n", ".cs")
    assert '"crypto/md5"' in code_view('import (\n\t"crypto/md5"\n)\n', ".go")


def test_js_template_literals_and_unknown_languages():
    text = "const t = `createHash('md5')`;\nh = createHash('sha1');\n"
    view = code_view(text, ".js")
    _same_shape(text, view)
    assert "md5" not in view and "createHash('sha1')" in view
    assert code_view("# ec.ECDH()\n", ".yaml") == "# ec.ECDH()\n"
