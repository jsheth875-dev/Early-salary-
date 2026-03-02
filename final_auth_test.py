#!/usr/bin/env python3

import requests
import json
import uuid
from datetime import datetime

BASE_URL = "https://salary-advance-app-3.preview.emergentagent.com/api"

def comprehensive_auth_test():
    """Comprehensive authentication test per review request"""
    
    print("=== COMPREHENSIVE AUTHENTICATION API TEST ===")
    print(f"Backend URL: {BASE_URL}")
    print(f"Test started at: {datetime.now()}")
    print()
    
    results = []
    
    # Generate unique test data to avoid conflicts
    import random
    unique_id = str(uuid.uuid4())[:6]
    random_digits = ''.join([str(random.randint(0, 9)) for _ in range(4)])
    test_user = {
        "name": "Test User",
        "email": f"testuser{unique_id}@example.com",  # Make unique
        "mobile": f"987654{random_digits}",  # Ensure exactly 10 digits
        "password": "test123"
    }
    
    print(f"Using test data: {json.dumps(test_user, indent=2)}")
    print()
    
    # Test 1: POST /api/signup - Create new user (per review request)
    print("1. POST /api/signup - Create new user")
    try:
        response = requests.post(f"{BASE_URL}/signup", json=test_user, timeout=10)
        print(f"   Status: {response.status_code}")
        print(f"   Response: {response.text}")
        
        if response.status_code == 200:
            data = response.json()
            if (data.get("success") == True and 
                "user" in data and 
                data["user"].get("name") == test_user["name"] and
                data["user"].get("email") == test_user["email"] and
                data["user"].get("mobile") == test_user["mobile"] and
                "employee_id" in data["user"]):
                results.append("✅ PASS: Signup creates user with correct fields")
            else:
                results.append("❌ FAIL: Signup response format incorrect")
        else:
            results.append(f"❌ FAIL: Signup returned {response.status_code}")
            
    except Exception as e:
        results.append(f"❌ FAIL: Signup request failed - {str(e)}")
    
    print()
    
    # Test 2: POST /api/login - Login with credentials (per review request)
    print("2. POST /api/login - Login with credentials")
    login_data = {"email": test_user["email"], "password": test_user["password"]}
    try:
        response = requests.post(f"{BASE_URL}/login", json=login_data, timeout=10)
        print(f"   Status: {response.status_code}")
        print(f"   Response: {response.text}")
        
        if response.status_code == 200:
            data = response.json()
            if (data.get("success") == True and "user" in data):
                results.append("✅ PASS: Login returns success=true and user object")
            else:
                results.append("❌ FAIL: Login response format incorrect")
        else:
            results.append(f"❌ FAIL: Login returned {response.status_code}")
            
    except Exception as e:
        results.append(f"❌ FAIL: Login request failed - {str(e)}")
    
    print()
    
    # Test 3: POST /api/login with wrong password (per review request)
    print("3. POST /api/login with wrong password")
    wrong_login = {"email": test_user["email"], "password": "wrongpassword"}
    try:
        response = requests.post(f"{BASE_URL}/login", json=wrong_login, timeout=10)
        print(f"   Status: {response.status_code}")
        print(f"   Response: {response.text}")
        
        if response.status_code == 400:
            data = response.json()
            if "Invalid email or password" in data.get("detail", ""):
                results.append("✅ PASS: Wrong password returns 400 with correct error")
            else:
                results.append("❌ FAIL: Wrong password error message incorrect")
        else:
            results.append(f"❌ FAIL: Wrong password should return 400, got {response.status_code}")
            
    except Exception as e:
        results.append(f"❌ FAIL: Wrong password test failed - {str(e)}")
    
    print()
    
    # Test 4: POST /api/signup with existing email (per review request)
    print("4. POST /api/signup with existing email")
    existing_user = {
        "name": "Another User",
        "email": test_user["email"],  # Same email
        "mobile": "1234567890",
        "password": "pass123"
    }
    try:
        response = requests.post(f"{BASE_URL}/signup", json=existing_user, timeout=10)
        print(f"   Status: {response.status_code}")
        print(f"   Response: {response.text}")
        
        if response.status_code == 400:
            data = response.json()
            if "Email already registered" in data.get("detail", ""):
                results.append("✅ PASS: Duplicate email returns 400 with correct error")
            else:
                results.append("❌ FAIL: Duplicate email error message incorrect")
        else:
            results.append(f"❌ FAIL: Duplicate email should return 400, got {response.status_code}")
            
    except Exception as e:
        results.append(f"❌ FAIL: Duplicate email test failed - {str(e)}")
    
    print()
    
    # Test 5: POST /api/logout (per review request)
    print("5. POST /api/logout")
    try:
        response = requests.post(f"{BASE_URL}/logout", timeout=10)
        print(f"   Status: {response.status_code}")
        print(f"   Response: {response.text}")
        
        if response.status_code == 200:
            data = response.json()
            if data.get("success") == True:
                results.append("✅ PASS: Logout returns success=true")
            else:
                results.append("❌ FAIL: Logout response format incorrect")
        else:
            results.append(f"❌ FAIL: Logout returned {response.status_code}")
            
    except Exception as e:
        results.append(f"❌ FAIL: Logout request failed - {str(e)}")
    
    print()
    
    # Summary
    print("=== TEST RESULTS SUMMARY ===")
    for result in results:
        print(result)
    
    passed = len([r for r in results if "✅ PASS" in r])
    failed = len([r for r in results if "❌ FAIL" in r])
    
    print(f"\nTotal: {len(results)} tests")
    print(f"Passed: {passed}")
    print(f"Failed: {failed}")
    
    if failed > 0:
        print("\n❌ SOME AUTHENTICATION TESTS FAILED")
        return False
    else:
        print("\n✅ ALL AUTHENTICATION TESTS PASSED")
        return True

if __name__ == "__main__":
    success = comprehensive_auth_test()
    exit(0 if success else 1)