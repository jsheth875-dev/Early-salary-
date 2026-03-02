#!/usr/bin/env python3
"""
Backend API Testing for Early Salary App - Authentication Endpoints
Testing the new authentication endpoints and verifying existing endpoints still work
"""

import requests
import json
import sys
import time

# Backend URL from frontend/.env
BACKEND_URL = "https://early-salary-app.preview.emergentagent.com/api"

def test_endpoint(method, endpoint, data=None, expected_status=200):
    """Helper function to test API endpoints"""
    url = f"{BACKEND_URL}{endpoint}"
    
    try:
        if method.upper() == "POST":
            response = requests.post(url, json=data, timeout=30)
        elif method.upper() == "GET":
            response = requests.get(url, timeout=30)
        else:
            return False, f"Unsupported method: {method}"
        
        print(f"\n{method} {endpoint}")
        print(f"Request data: {data}")
        print(f"Status: {response.status_code}")
        print(f"Response: {response.text}")
        
        if response.status_code == expected_status:
            return True, response.json() if response.text else {}
        else:
            return False, f"Expected status {expected_status}, got {response.status_code}: {response.text}"
            
    except requests.exceptions.RequestException as e:
        return False, f"Network error: {str(e)}"
    except json.JSONDecodeError as e:
        return False, f"JSON decode error: {str(e)}"
    except Exception as e:
        return False, f"Unexpected error: {str(e)}"

def main():
    """Test the authentication endpoints and verify existing endpoints"""
    
    print("🚀 Testing Early Salary App Backend API Authentication Endpoints")
    print("=" * 80)
    
    test_results = []
    
    # Test 1: POST /api/login - Send OTP to mobile number
    print("\n📱 Test 1: POST /api/login - Send OTP to mobile number")
    success, result = test_endpoint("POST", "/login", {"mobile": "9876543210"})
    test_results.append(("POST /api/login", success, result))
    
    if success:
        # Verify response structure
        if isinstance(result, dict):
            required_fields = ["success", "message"]
            has_required = all(field in result for field in required_fields)
            has_demo_otp = "demo_otp" in result
            
            if has_required and result.get("success") == True:
                print(f"✅ Login endpoint working - OTP: {result.get('demo_otp', 'Not provided')}")
            else:
                print(f"❌ Response missing required fields or success=false")
                success = False
        else:
            print(f"❌ Invalid response format")
            success = False
    else:
        print(f"❌ Login endpoint failed: {result}")
    
    # Test 2: POST /api/verify-otp - Verify OTP  
    print("\n🔐 Test 2: POST /api/verify-otp - Verify OTP")
    success2, result2 = test_endpoint("POST", "/verify-otp", {"mobile": "9876543210", "otp": "123456"})
    test_results.append(("POST /api/verify-otp", success2, result2))
    
    if success2:
        # Verify response structure
        if isinstance(result2, dict):
            required_fields = ["success", "user"]
            has_required = all(field in result2 for field in required_fields)
            
            if has_required and result2.get("success") == True:
                user = result2.get("user", {})
                if "id" in user and "mobile" in user and "employee_id" in user:
                    print(f"✅ OTP verification working - User ID: {user.get('id')}, Employee: {user.get('employee_id')}")
                else:
                    print(f"❌ User object missing required fields")
                    success2 = False
            else:
                print(f"❌ Response missing required fields or success=false")
                success2 = False
        else:
            print(f"❌ Invalid response format")
            success2 = False
    else:
        print(f"❌ OTP verification failed: {result2}")
    
    # Test 3: POST /api/logout - Logout user
    print("\n🚪 Test 3: POST /api/logout - Logout user") 
    success3, result3 = test_endpoint("POST", "/logout")
    test_results.append(("POST /api/logout", success3, result3))
    
    if success3:
        if isinstance(result3, dict) and result3.get("success") == True and result3.get("message") == "Logged out successfully":
            print("✅ Logout endpoint working")
        else:
            print(f"❌ Logout response incorrect: {result3}")
            success3 = False
    else:
        print(f"❌ Logout endpoint failed: {result3}")
    
    # Test 4: POST /api/init-demo-data - Initialize demo data (existing endpoint)
    print("\n🎭 Test 4: POST /api/init-demo-data - Initialize demo data")
    success4, result4 = test_endpoint("POST", "/init-demo-data")
    test_results.append(("POST /api/init-demo-data", success4, result4))
    
    if success4:
        print("✅ Demo data initialization working")
    else:
        print(f"❌ Demo data initialization failed: {result4}")
    
    # Test 5: GET /api/employee/emp_001 - Get employee data (existing endpoint)
    print("\n👤 Test 5: GET /api/employee/emp_001 - Get employee data")
    success5, result5 = test_endpoint("GET", "/employee/emp_001")
    test_results.append(("GET /api/employee/emp_001", success5, result5))
    
    if success5:
        if isinstance(result5, dict) and "name" in result5 and "monthly_salary" in result5:
            print(f"✅ Employee endpoint working - Name: {result5.get('name')}, Salary: ₹{result5.get('monthly_salary')}")
        else:
            print(f"❌ Employee data format incorrect")
            success5 = False
    else:
        print(f"❌ Employee endpoint failed: {result5}")
    
    # Test 6: GET /api/early-salary/eligibility/emp_001 - Check eligibility (existing endpoint)
    print("\n💰 Test 6: GET /api/early-salary/eligibility/emp_001 - Check eligibility")
    success6, result6 = test_endpoint("GET", "/early-salary/eligibility/emp_001")
    test_results.append(("GET /api/early-salary/eligibility/emp_001", success6, result6))
    
    if success6:
        if isinstance(result6, dict) and "eligible" in result6:
            print(f"✅ Eligibility endpoint working - Eligible: {result6.get('eligible')}")
        else:
            print(f"❌ Eligibility data format incorrect")
            success6 = False
    else:
        print(f"❌ Eligibility endpoint failed: {result6}")
    
    # Summary
    print("\n" + "=" * 80)
    print("📊 TEST SUMMARY")
    print("=" * 80)
    
    passed_tests = 0
    total_tests = len(test_results)
    
    for test_name, success, result in test_results:
        status = "✅ PASS" if success else "❌ FAIL"
        print(f"{status} {test_name}")
        if success:
            passed_tests += 1
    
    print(f"\n🎯 Results: {passed_tests}/{total_tests} tests passed")
    
    if passed_tests == total_tests:
        print("🎉 All tests passed! Authentication endpoints are working correctly.")
        return True
    else:
        print("⚠️  Some tests failed. Check the details above.")
        return False

if __name__ == "__main__":
    success = main()
    sys.exit(0 if success else 1)