#!/usr/bin/env python3
"""
Backend API Testing for Early Salary App - Authentication Endpoints
Testing the email/password authentication system per review request
"""

import requests
import json
import sys
from datetime import datetime

# Backend URL from review request
BACKEND_URL = "https://salary-advance-app-3.preview.emergentagent.com/api"

def test_endpoint(method, endpoint, data=None, expected_status=200):
    """Helper function to test API endpoints"""
    url = f"{BACKEND_URL}{endpoint}"
    
    try:
        if method.upper() == "POST":
            response = requests.post(url, json=data, timeout=30)
        elif method.upper() == "GET":
            response = requests.get(url, timeout=30)
        else:
            return False, f"Unsupported method: {method}", None
        
        print(f"\n{method} {endpoint}")
        print(f"Request data: {data}")
        print(f"Status: {response.status_code}")
        print(f"Response: {response.text}")
        
        return response.status_code == expected_status, response.json() if response.text else {}, response.status_code
            
    except requests.exceptions.RequestException as e:
        return False, f"Network error: {str(e)}", None
    except json.JSONDecodeError as e:
        return False, f"JSON decode error: {str(e)}", None
    except Exception as e:
        return False, f"Unexpected error: {str(e)}", None

def main():
    """Test the authentication endpoints as per review request"""
    
    print("🚀 Testing Authentication API Endpoints - Review Request")
    print("=" * 80)
    print(f"Backend URL: {BACKEND_URL}")
    print(f"Test started at: {datetime.now()}")
    print()
    
    test_results = []
    
    # Test data as specified in review request
    new_user_data = {
        "name": "Test User",
        "email": "test@example.com", 
        "mobile": "9876543210",
        "password": "test123"
    }
    
    login_data = {
        "email": "test@example.com",
        "password": "test123"
    }
    
    wrong_login_data = {
        "email": "test@example.com",
        "password": "wrongpassword"
    }
    
    duplicate_user_data = {
        "name": "Another User",
        "email": "test@example.com",
        "mobile": "1234567890",
        "password": "pass123"
    }
    
    # Test 1: POST /api/signup - Create new user
    print("📝 Test 1: POST /api/signup - Create new user")
    success, result, status_code = test_endpoint("POST", "/signup", new_user_data, 200)
    test_results.append(("POST /api/signup", success, result, status_code))
    
    if success:
        # Verify response structure
        if (isinstance(result, dict) and 
            result.get("success") == True and
            "user" in result and
            result["user"].get("name") == new_user_data["name"] and
            result["user"].get("email") == new_user_data["email"] and
            result["user"].get("mobile") == new_user_data["mobile"] and
            "employee_id" in result["user"]):
            print("✅ Signup endpoint working correctly")
        else:
            print(f"❌ Signup response format incorrect: {result}")
            success = False
    else:
        print(f"❌ Signup failed: {result}")
    
    # Test 2: POST /api/login - Login with correct credentials
    print("\n🔐 Test 2: POST /api/login - Login with correct credentials")
    success2, result2, status_code2 = test_endpoint("POST", "/login", login_data, 200)
    test_results.append(("POST /api/login (correct)", success2, result2, status_code2))
    
    if success2:
        if (isinstance(result2, dict) and
            result2.get("success") == True and
            "user" in result2):
            print("✅ Login endpoint working correctly")
        else:
            print(f"❌ Login response format incorrect: {result2}")
            success2 = False
    else:
        print(f"❌ Login failed: {result2}")
    
    # Test 3: POST /api/login - Wrong password
    print("\n⚠️  Test 3: POST /api/login - Wrong password")
    success3, result3, status_code3 = test_endpoint("POST", "/login", wrong_login_data, 400)
    test_results.append(("POST /api/login (wrong password)", success3, result3, status_code3))
    
    if success3:
        if (isinstance(result3, dict) and
            "Invalid email or password" in result3.get("detail", "")):
            print("✅ Wrong password correctly rejected")
        else:
            print(f"❌ Wrong password error message incorrect: {result3}")
            success3 = False
    elif status_code3 == 400:
        print("✅ Wrong password correctly returned 400 error")
        success3 = True
    else:
        print(f"❌ Wrong password test failed: {result3}")
    
    # Test 4: POST /api/signup - Existing email
    print("\n🔄 Test 4: POST /api/signup - Existing email")
    success4, result4, status_code4 = test_endpoint("POST", "/signup", duplicate_user_data, 400)
    test_results.append(("POST /api/signup (existing email)", success4, result4, status_code4))
    
    if success4:
        if (isinstance(result4, dict) and
            "Email already registered" in result4.get("detail", "")):
            print("✅ Duplicate email correctly rejected")
        else:
            print(f"❌ Duplicate email error message incorrect: {result4}")
            success4 = False
    elif status_code4 == 400:
        print("✅ Duplicate email correctly returned 400 error")
        success4 = True
    else:
        print(f"❌ Duplicate email test failed: {result4}")
    
    # Test 5: POST /api/logout
    print("\n🚪 Test 5: POST /api/logout")
    success5, result5, status_code5 = test_endpoint("POST", "/logout", None, 200)
    test_results.append(("POST /api/logout", success5, result5, status_code5))
    
    if success5:
        if (isinstance(result5, dict) and
            result5.get("success") == True):
            print("✅ Logout endpoint working correctly")
        else:
            print(f"❌ Logout response format incorrect: {result5}")
            success5 = False
    else:
        print(f"❌ Logout failed: {result5}")
    
    # Summary
    print("\n" + "=" * 80)
    print("📊 AUTHENTICATION API TEST RESULTS")
    print("=" * 80)
    
    passed_tests = 0
    total_tests = len(test_results)
    
    for test_name, success, result, status_code in test_results:
        status = "✅ PASS" if success else "❌ FAIL"
        print(f"{status} {test_name}")
        if success:
            passed_tests += 1
        else:
            print(f"    Error: {result}")
    
    print(f"\n🎯 Results: {passed_tests}/{total_tests} tests passed")
    
    if passed_tests == total_tests:
        print("🎉 All authentication tests passed! Endpoints working correctly.")
        return True
    else:
        print("⚠️  Some authentication tests failed. Check the details above.")
        return False

if __name__ == "__main__":
    success = main()
    sys.exit(0 if success else 1)